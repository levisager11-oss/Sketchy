// How the screen talks to a room, and to the lobby of quick play.
import type { ClientMsg, ServerMsg } from "../shared/room";
import type { Lang } from "../shared/words";
import { saved } from "./store";

export const SERVER: string = import.meta.env.VITE_SERVER || "ws://localhost:8787";
const HTTP = SERVER.replace(/^ws/, "http");

export interface Conn {
  /** false when there is no connection right now (the message is not kept) */
  send(msg: ClientMsg): boolean;
  close(): void;
}
export interface Handlers {
  msg(m: ServerMsg): void;
  /** The room can't be used (wrong code, full, closed): code says why. */
  fatal(code: string): void;
  status(online: boolean): void;
}

export function randomCode(): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export function connect(code: string, opt: { create?: boolean; pub?: boolean; lang: Lang }, h: Handlers): Conn {
  let ws: WebSocket | null = null;
  let closed = false, tries = 0, everOpen = false;
  let ping = 0, retry = 0;

  const open = () => {
    const q = new URLSearchParams({ pid: saved.pid });
    if (opt.create && !everOpen) { q.set("create", "1"); q.set("lang", opt.lang); if (opt.pub) q.set("pub", "1"); }
    ws = new WebSocket(`${SERVER}/ws/${code}?${q}`);
    ws.onopen = () => {
      tries = 0; everOpen = true;
      ws!.send(JSON.stringify({ t: "hi", name: saved.name, av: saved.av } satisfies ClientMsg));
      h.status(true);
      clearInterval(ping);
      ping = window.setInterval(() => { if (ws?.readyState === 1) ws.send("ping"); }, 20000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      let m: ServerMsg;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === "err" && m.fatal) { closed = true; h.fatal(m.e); return; }
      if (m.t === "out") { closed = true; h.fatal(m.why); return; }
      h.msg(m);
    };
    ws.onclose = (e) => {
      clearInterval(ping);
      if (closed) return;
      if (e.code === 4001) { closed = true; h.fatal("replaced"); return; }
      if (e.code === 4002) { closed = true; h.fatal("kicked"); return; }
      if (e.code === 1000) { closed = true; h.fatal("closed"); return; }
      h.status(false);
      if (++tries > 10) { closed = true; h.fatal(everOpen ? "lost" : "offline"); return; }
      retry = window.setTimeout(open, Math.min(4000, 350 * tries));
    };
  };
  open();

  return {
    send(msg) {
      if (ws?.readyState !== 1) return false;
      ws.send(JSON.stringify(msg));
      return true;
    },
    close() {
      closed = true;
      clearInterval(ping); clearTimeout(retry);
      try { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "leave" })); ws?.close(); } catch { /* gone already */ }
    },
  };
}

export interface QuickAnswer { room?: string; wait?: boolean; locked?: number; offline?: boolean }

/** "Play now": a room to join, or the news that nobody else is there yet. */
export async function quick(lang: Lang): Promise<QuickAnswer> {
  try {
    const res = await fetch(`${HTTP}/quick?lang=${lang}&pid=${saved.pid}`, { method: "POST" });
    if (!res.ok) return { offline: true };
    return await res.json();
  } catch {
    return { offline: true };
  }
}

/** Waits in the lobby (while the player plays alone); found is called with a room to join. */
export function waitForPlayers(lang: Lang, found: (code: string) => void, locked: (secs: number) => void): { later(): void; close(): void } {
  let ws: WebSocket | null = null;
  let closed = false, ping = 0, retry = 0, tries = 0;
  const open = () => {
    ws = new WebSocket(`${SERVER}/lobby?lang=${lang}&pid=${saved.pid}`);
    ws.onopen = () => {
      tries = 0;
      clearInterval(ping);
      ping = window.setInterval(() => { if (ws?.readyState === 1) ws.send("ping"); }, 20000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      try {
        const m = JSON.parse(e.data);
        if (m.t === "match" && typeof m.code === "string") found(m.code);
        if (m.t === "err" && String(m.e).startsWith("locked:")) { closed = true; locked(Number(String(m.e).slice(7)) || 60); }
      } catch { /* not for us */ }
    };
    ws.onclose = (e) => {
      clearInterval(ping);
      // Another tab of this browser is waiting now: one is enough.
      if (e.code === 4001) closed = true;
      if (closed || ++tries > 6) return;
      retry = window.setTimeout(open, 1500 * tries);
    };
  };
  open();
  return {
    later() { if (ws?.readyState === 1) ws.send("later"); },
    close() { closed = true; clearInterval(ping); clearTimeout(retry); try { ws?.close(); } catch { /* gone */ } },
  };
}
