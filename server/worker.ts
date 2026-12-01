// The online side of Sketchy on Cloudflare. One Durable Object per room: players connect with
// a WebSocket, the room keeps its state in storage so it survives being put to sleep. One more
// object, the lobby, knows the open quick-play rooms and who is waiting for one.
import { DurableObject } from "cloudflare:workers";
import type { Op } from "../src/shared/draw";
import { LobbyCore, LobbyState, newLobby } from "../src/shared/lobby";
import { ClientMsg, MAX_PUBLIC, RoomCore, RoomState, ServerMsg, newRoom } from "../src/shared/room";
import type { Lang } from "../src/shared/words";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  LOBBY: DurableObjectNamespace<Lobby>;
}

const CODE = /^[A-Z0-9]{4,8}$/;
const PID = /^[A-Za-z0-9_-]{16,64}$/;
const cors = { "Access-Control-Allow-Origin": "*" };
const lang = (v: string | null): Lang => (v === "de" ? "de" : "en");
const lobbyOf = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName("main"));

/** A key for an address that isn't the address: locks follow it, nothing else is kept. */
async function addressKey(req: Request): Promise<string> {
  const ip = req.headers.get("CF-Connecting-IP");
  if (!ip) return "";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`sketchy:${ip}`));
  return "a:" + Array.from(new Uint8Array(hash).slice(0, 9), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The id a player has in a room, made from the secret id of their browser. Everyone in a room
 * sees each other's ids; the secret one never leaves the server, so nobody can pose as another.
 */
async function publicId(pid: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`sketchy:player:${pid}`));
  return Array.from(new Uint8Array(hash).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST" } });
    if (url.pathname === "/quick" || url.pathname === "/lobby") return lobbyOf(env).fetch(req);
    const m = url.pathname.match(/^\/ws\/([A-Za-z0-9]+)$/);
    if (!m) return new Response("Sketchy rooms are running.", { headers: cors });
    const code = m[1].toUpperCase();
    if (!CODE.test(code)) return new Response("bad code", { status: 400, headers: cors });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426, headers: cors });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

/** What a connection remembers: whether the player is in the room yet, and their address key. */
interface Tag { in?: boolean; ik?: string }

function refuse(e: string): Response {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].send(JSON.stringify({ t: "err", e, fatal: true }));
  pair[1].close(4000, e);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

export class Room extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private loaded = false;
  /** Storing is held back a moment, so a stroke isn't a write per point. */
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private savedPhase = "";
  private stateDirty = false;
  private alarmAt = 0;
  private told = { n: -1, at: 0 };
  /** Messages per connection in the running second */
  private pace = new WeakMap<WebSocket, { t: number; n: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alive pings are answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private async load() {
    if (this.loaded) return;
    const got = await this.ctx.storage.get<RoomState | Op[]>(["s", "ops"]);
    const s = got.get("s") as RoomState | undefined;
    this.core = s ? new RoomCore(s, (got.get("ops") as Op[] | undefined) ?? []) : null;
    this.savedPhase = s ? s.phase : "";
    this.loaded = true;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const code = url.pathname.split("/").pop()!.toUpperCase();
    const secret = url.searchParams.get("pid") ?? "";
    const create = url.searchParams.get("create") === "1";
    if (!PID.test(secret)) return refuse("bad");
    const pid = await publicId(secret);
    await this.load();
    const ik = await addressKey(req);
    // Left empty a moment ago and not cleared away yet: that room is over.
    if (this.core?.empty && !this.ctx.getWebSockets().length) await this.clear();
    if (!this.core) {
      if (!create) return refuse("no_room");
      this.core = new RoomCore(newRoom(code, url.searchParams.get("pub") === "1", lang(url.searchParams.get("lang"))));
      await this.ctx.storage.put("s", this.core.s);
      this.savedPhase = this.core.s.phase;
    }
    if (this.core.s.pub && !this.core.find(pid)) {
      const wait = await lobbyOf(this.env).locked(pid, ik);
      if (wait > 0) return refuse(`locked:${wait}`);
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1], [pid]);
    pair[1].serializeAttachment({ ik } satisfies Tag);
    // A room nobody says hello to is cleared away by its alarm.
    if (this.core.empty) await this.setAlarm(Date.now() + 30000);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string" || data.length > 9000) return;
    // Nobody draws or types faster than this: the rest of a flood is dropped.
    const now0 = Date.now(), seen = this.pace.get(ws);
    if (!seen || now0 - seen.t >= 1000) this.pace.set(ws, { t: now0, n: 1 });
    else if (++seen.n > 50) return;
    await this.load();
    if (!this.core) {
      // The room was cleared away between connecting and saying hello.
      try { ws.send(JSON.stringify({ t: "err", e: "no_room", fatal: true })); ws.close(4000, "no_room"); } catch { /* gone already */ }
      return;
    }
    const [pid] = this.ctx.getTags(ws);
    const tag = (ws.deserializeAttachment() ?? {}) as Tag;
    let msg: ClientMsg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== "object") return;
    const now = Date.now();
    if (msg.t === "hi") {
      if (tag.in) return;
      const err = this.core.join(pid, msg.name, msg.av, now, tag.ik);
      if (err) {
        try { ws.send(JSON.stringify({ t: "err", e: err, fatal: true })); ws.close(4000, err); } catch { /* gone already */ }
        await this.sync(now);
        return;
      }
      // One connection per player: a new tab takes over.
      for (const old of this.ctx.getWebSockets(pid)) if (old !== ws) { try { old.close(4001, "replaced"); } catch { /* gone */ } }
      ws.serializeAttachment({ ...tag, in: true } satisfies Tag);
      await this.sync(now);
      return;
    }
    if (!tag.in) return;
    if (msg.t === "gal") {
      const i = Math.round(Number(msg.i));
      const o = this.core.shots.find((s) => s.i === i)?.ops ?? (await this.ctx.storage.get<Op[]>(`g:${i}`));
      if (o) this.post(ws, { t: "shot", i, o });
      return;
    }
    const err = this.core.handle(pid, msg, now);
    if (err) this.post(ws, { t: "err", e: err });
    if (msg.t === "leave") { try { ws.close(1000, "left"); } catch { /* gone */ } }
    await this.sync(now);
  }

  async webSocketClose(ws: WebSocket) { await this.left(ws); }
  async webSocketError(ws: WebSocket) { await this.left(ws); }

  private async left(ws: WebSocket) {
    await this.load();
    if (!this.core) return;
    const [pid] = this.ctx.getTags(ws);
    const tag = (ws.deserializeAttachment() ?? {}) as Tag;
    const now = Date.now();
    const still = this.ctx.getWebSockets(pid).some((w) => w !== ws && w.readyState === WebSocket.OPEN);
    if (tag.in && !still) this.core.drop(pid, now);
    await this.sync(now);
  }

  async alarm() {
    this.alarmAt = 0;
    await this.load();
    if (!this.core) return;
    const now = Date.now();
    // A connection that never said hello holds no place.
    if (this.core.empty) for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, "idle"); } catch { /* gone */ } }
    this.core.tick(now);
    await this.sync(now);
  }

  private post(ws: WebSocket, m: ServerMsg) {
    try { ws.send(JSON.stringify(m)); } catch { /* closing */ }
  }

  private joined(pid?: string): WebSocket[] {
    return this.ctx.getWebSockets(pid).filter((ws) => ((ws.deserializeAttachment() ?? {}) as Tag).in);
  }

  private async setAlarm(at: number) {
    if (at === this.alarmAt) return;
    this.alarmAt = at;
    if (at) await this.ctx.storage.setAlarm(at); else await this.ctx.storage.deleteAlarm();
  }

  /** Sends what changed, stores the room and sets the next wake-up. */
  private async sync(now: number) {
    const core = this.core!;
    const s = core.s;
    // Players voted out or reported: the lobby keeps count (with the address key, so a fresh
    // browser doesn't lift a lock).
    const keyOf = (id: string) => (this.ctx.getWebSockets(id).map((ws) => (ws.deserializeAttachment() ?? {}) as Tag)[0] ?? {}).ik ?? "";
    for (const k of core.strikes.splice(0)) {
      // Three reports only lock someone when they come from three connections, not three tabs.
      this.ctx.waitUntil(lobbyOf(this.env).strike(k.kind, k.id, keyOf(k.by) || k.by, keyOf(k.id)));
    }
    for (const g of core.gone.splice(0)) {
      for (const ws of this.ctx.getWebSockets(g.id)) {
        this.post(ws, { t: "out", why: g.why });
        try { ws.close(4002, g.why); } catch { /* gone already */ }
      }
    }
    if (core.out.length || core.dirty || core.whoDirty) this.stateDirty = true;
    for (const o of core.out.splice(0)) {
      const text = JSON.stringify(o.m);
      for (const pid of core.targets(o)) for (const ws of this.joined(pid)) { try { ws.send(text); } catch { /* closing */ } }
    }
    if (core.whoDirty) {
      core.whoDirty = false;
      const text = JSON.stringify({ t: "who", p: core.who() } satisfies ServerMsg);
      for (const ws of this.joined()) { try { ws.send(text); } catch { /* closing */ } }
    }
    if (core.dirty) {
      core.dirty = false;
      for (const ws of this.joined()) {
        const [pid] = this.ctx.getTags(ws);
        if (core.find(pid)) this.post(ws, { t: "view", v: core.view(pid, now) });
      }
    }

    // The lobby hears how many are really there (a full room counts as full even with someone away).
    const there = s.players.length >= MAX_PUBLIC ? MAX_PUBLIC : core.live().length;
    if (s.pub && (there !== this.told.n || now - this.told.at > 4 * 60000)) {
      this.told = { n: there, at: now };
      this.ctx.waitUntil(lobbyOf(this.env).report(s.code, s.set.lang, there));
    }

    // Nobody left (and nobody on the way in): the room and everything in it is deleted.
    if (core.empty && !this.ctx.getWebSockets().length) { await this.clear(); return; }

    if (core.wipe) {
      core.wipe = false;
      const old = await this.ctx.storage.list({ prefix: "g:" });
      if (old.size) await this.ctx.storage.delete([...old.keys()]);
    }
    for (const shot of core.shots.splice(0)) await this.ctx.storage.put(`g:${shot.i}`, shot.ops);
    // A new phase is stored at once; everything else (points, strokes) a moment later, together.
    if (s.phase !== this.savedPhase) await this.save();
    else if ((this.stateDirty || core.opsDirty) && !this.saveTimer) {
      this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.save(); }, core.opsDirty && !this.stateDirty ? 3000 : 1500);
    }

    let wake = core.wake(now);
    if (core.empty) wake = now + 30000;
    else if (s.pub) wake = Math.min(wake || Infinity, this.told.at + 4 * 60000 + 1000);
    await this.setAlarm(wake);
  }

  private async clear() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    this.alarmAt = 0;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.core = null;
    this.savedPhase = "";
    this.stateDirty = false;
    this.told = { n: -1, at: 0 };
  }

  private async save() {
    const core = this.core;
    if (!core) return;
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const put: Record<string, unknown> = {};
    if (this.stateDirty || core.s.phase !== this.savedPhase) put.s = core.s;
    if (core.opsDirty) put.ops = core.ops;
    this.stateDirty = false;
    core.opsDirty = false;
    this.savedPhase = core.s.phase;
    if (Object.keys(put).length) await this.ctx.storage.put(put);
  }
}

/** What a waiting quick-play player's connection remembers. */
interface Waiter { pid: string; snooze: number; seen: string[] }

export class Lobby extends DurableObject<Env> {
  private core: LobbyCore | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private async load(): Promise<LobbyCore> {
    this.core ??= new LobbyCore((await this.ctx.storage.get<LobbyState>("s")) ?? newLobby());
    return this.core;
  }
  private async save() { if (this.core) await this.ctx.storage.put("s", this.core.s); }

  /** Waiting players of a language who can be offered a room now. */
  private waiters(lang: Lang, now: number, not = ""): { ws: WebSocket; w: Waiter }[] {
    return this.ctx.getWebSockets(lang)
      .map((ws) => ({ ws, w: ws.deserializeAttachment() as Waiter }))
      .filter((x) => x.w && x.w.pid !== not && x.w.snooze < now && x.ws.readyState === WebSocket.OPEN);
  }

  private offer(list: { ws: WebSocket; w: Waiter }[], code: string) {
    for (const { ws, w } of list.slice(0, MAX_PUBLIC - 1)) {
      if (w.seen.includes(code)) continue;
      w.seen = [...w.seen.slice(-8), code];
      ws.serializeAttachment(w);
      try { ws.send(JSON.stringify({ t: "match", code })); } catch { /* closing */ }
    }
  }

  // Called by rooms.

  async report(code: string, lang: Lang, n: number) {
    const core = await this.load(), now = Date.now();
    core.report(code, lang, n, now);
    await this.save();
    // A room with space and people waiting: tell them.
    if (n >= 1 && n < MAX_PUBLIC) this.offer(this.waiters(lang, now), code);
  }

  async strike(kind: "kick" | "report", id: string, by: string, ik: string) {
    const core = await this.load();
    if (core.strike(kind, id, by, Date.now())) core.lockAlso(id, ik);
    await this.save();
  }

  async locked(pid: string, ik: string): Promise<number> {
    return (await this.load()).locked([pid, ik], Date.now());
  }

  // Called by players.

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const secret = url.searchParams.get("pid") ?? "";
    const lg = lang(url.searchParams.get("lang"));
    const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, "Content-Type": "application/json" } });
    if (!PID.test(secret)) return new Response("bad", { status: 400, headers: cors });
    const pid = await publicId(secret);
    const core = await this.load(), now = Date.now();
    const wait = core.locked([pid, await addressKey(req)], now);

    if (url.pathname === "/quick") {
      // "Play now": a room with space, or a new one together with someone who is waiting.
      if (wait) return json({ locked: wait });
      let code = core.find(lg, now);
      if (!code) {
        const others = this.waiters(lg, now, pid);
        if (!others.length) return json({ wait: true });
        code = core.open(lg, now);
        await this.save();
        this.offer(others, code);
      }
      return json({ room: code });
    }

    // Waiting (while playing alone): the lobby says when someone else wants to play.
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426, headers: cors });
    if (wait) return refuse(`locked:${wait}`);
    const pair = new WebSocketPair();
    for (const old of this.ctx.getWebSockets(lg)) {
      if ((old.deserializeAttachment() as Waiter)?.pid === pid) { try { old.close(4001, "replaced"); } catch { /* gone */ } }
    }
    this.ctx.acceptWebSocket(pair[1], [lg]);
    const me: Waiter = { pid, snooze: 0, seen: [] };
    pair[1].serializeAttachment(me);
    let code = core.find(lg, now);
    const others = this.waiters(lg, now, pid);
    if (!code && others.length) {
      code = core.open(lg, now);
      await this.save();
    }
    if (code) this.offer([{ ws: pair[1], w: me }, ...others], code);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string" || data.length > 100) return;
    const w = ws.deserializeAttachment() as Waiter | null;
    if (!w) return;
    // "Not now": no offers for a while.
    if (data === "later") { w.snooze = Date.now() + 90000; ws.serializeAttachment(w); }
  }

  async webSocketClose() { /* a waiter left: nothing to keep */ }
  async webSocketError() { /* the same */ }
}
