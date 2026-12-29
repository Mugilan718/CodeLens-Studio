import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler, ErrorRequestHandler } from "express";
import { reporter, type Config, type Context } from "./shared";
export function backend(config: Config, routes: Record<string, string>) {
  const start = reporter(config);
  const local = new AsyncLocalStorage<{
    ctx: Context;
    root: ReturnType<typeof start>;
  }>();
  const middleware: RequestHandler = (req, res, next) => {
    const [trace, parent, id] = (req.get("x-lens") || "").split(".");
    const symbol = routes[req.method + " " + req.path];
    if (
      !symbol ||
      id !== config.snapshot ||
      ![trace, parent].every((s) => /^[a-f0-9-]{36}$/.test(s))
    )
      return next();
    const root = start({ trace, parent }, "http-server", symbol);
    res.once("finish", () => {
      root.s.http = res.statusCode;
      root.finish();
    });
    res.once("close", () => {
      if (!res.writableFinished) {
        root.s.status = "incomplete";
        root.finish();
      }
    });
    local.run({ ctx: root.ctx, root }, next);
  };
  const errors: ErrorRequestHandler = (err, _req, _res, next) => {
    const root = local.getStore()?.root;
    if (root) {
      root.s.status = "error";
      root.s.error = "Exception";
    }
    next(err);
  };
  function run<T>(symbol: string, fn: () => T): T {
    const active = local.getStore();
    if (!active) return fn();
    const step = start(active.ctx, "function", symbol);
    return step.run(() => local.run({ ...active, ctx: step.ctx }, fn));
  }
  function output(key: "total" | "count", value: number) {
    const active = local.getStore();
    if (active && Number.isSafeInteger(value) && value >= 0)
      active.root.s[key] = value;
  }
  return { middleware, errors, run, output };
}
export type Backend = ReturnType<typeof backend>;
