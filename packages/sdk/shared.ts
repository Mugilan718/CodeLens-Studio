import type { Span } from "../core/model";
export type Config = {
  collector: string;
  project: string;
  snapshot: string;
  token: string;
};
export type Context = { trace: string; parent?: string };
export function reporter(config: Config, deliver?: (batch: Span[]) => void) {
  const queue: Span[] = [];
  let pending = false,
    inflight = 0;
  function flush() {
    pending = false;
    const batch = queue.splice(0, 64);
    if (deliver) {
      deliver(batch);
      return;
    }
    if (inflight >= 4) return;
    inflight++;
    try {
      void fetch(config.collector + "/ingest", {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + config.token,
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(2500),
      })
        .catch(() => {})
        .finally(() => inflight--);
    } catch {
      inflight--;
    }
  }
  return function begin(ctx: Context, kind: Span["kind"], symbol: string) {
    const at = performance.now();
    const s: Span = {
      schemaVersion: 1,
      project: config.project,
      snapshot: config.snapshot,
      ...ctx,
      id: crypto.randomUUID(),
      kind,
      symbol,
      started: Date.now(),
      ms: 0,
      status: "ok",
    };
    let done = false;
    function finish(error?: unknown) {
      if (done) return;
      done = true;
      s.ms = performance.now() - at;
      if (error !== undefined) {
        s.error =
          error instanceof TypeError
            ? "TypeError"
            : error instanceof RangeError
              ? "RangeError"
              : "Exception";
        s.status = "error";
      }
      if (s.http && s.http >= 400) s.status = "error";
      if (queue.length < 64) queue.push(s);
      if (!pending) {
        pending = true;
        setTimeout(flush, 12);
      }
    }
    function run<T>(fn: () => T): T {
      try {
        const value = fn();
        if (value instanceof Promise)
          value.then(
            () => finish(),
            (e) => finish(e ?? true),
          );
        else finish();
        return value;
      } catch (e) {
        finish(e ?? true);
        throw e;
      }
    }
    return { s, finish, run, ctx: { trace: s.trace, parent: s.id } };
  };
}
