// A room with players, driven by hand: the tests play the time.
import { ClientMsg, Out, RoomCore, ServerMsg, newRoom } from "../src/shared/room";

/** A random source that gives the listed numbers in turn, then 0.99 (so no twist by chance). */
export function fixed(...vals: number[]): () => number {
  let i = 0;
  return () => (i < vals.length ? vals[i++] : 0.99);
}

export class Table {
  core: RoomCore;
  now = 1_000_000;
  sent: Out[] = [];
  constructor(pub = false, rnd: () => number = fixed()) {
    this.core = new RoomCore(newRoom("TEST", pub, "en"), [], rnd);
  }
  join(id: string, name = id) { const e = this.core.join(id, name, "", this.now); this.flush(); return e; }
  do(id: string, m: ClientMsg) { const e = this.core.handle(id, m, this.now); this.flush(); return e; }
  pass(ms: number) { this.now += ms; this.core.tick(this.now); this.flush(); }
  flush() { this.sent.push(...this.core.out); this.core.out = []; }
  view(id: string) { return this.core.view(id, this.now); }
  /** Messages of one kind that reached a player. */
  got<T extends ServerMsg["t"]>(id: string, t: T): Extract<ServerMsg, { t: T }>[] {
    return this.sent.filter((o) => o.m.t === t && this.core.targets(o).includes(id)).map((o) => o.m as Extract<ServerMsg, { t: T }>);
  }
  /** Starts a game of the given players and lets the first drawer pick the first word. */
  start(...ids: string[]) {
    for (const id of ids) this.join(id);
    this.do(ids[0], { t: "start" });
    this.do(this.core.s.drawer, { t: "pick", i: 0 });
  }
}
