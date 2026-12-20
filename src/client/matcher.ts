// Loads the game's matcher (src/shared/match.ts) once, when a draw challenge first needs it.
import { Matcher } from "../shared/match";

let loading: Promise<Matcher> | null = null;
export let ready: Matcher | null = null;

export function loadMatcher(): Promise<Matcher> {
  if (!loading) {
    loading = fetch("./matcher.bin")
      .then((r) => { if (!r.ok) throw new Error("no matcher"); return r.arrayBuffer(); })
      .then((b) => (ready = new Matcher(b)));
    loading.catch(() => { loading = null; });
  }
  return loading;
}
