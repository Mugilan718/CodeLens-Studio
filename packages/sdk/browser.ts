import { reporter, type Config, type Context } from "./shared";
export function browser(
  config: Config,
  endpoints: string[],
  deliver?: Parameters<typeof reporter>[1],
) {
  const start = reporter(config, deliver);
  function scope(ctx: Context): Scope {
    return {
      run<T>(symbol: string, fn: (child: Scope) => T): T {
        const step = start(ctx, "function", symbol);
        return step.run(() => fn(scope(step.ctx)));
      },
      request(symbol: string, path: string, init: RequestInit = {}) {
        const url = new URL(path, location.href);
        if (
          url.origin !== location.origin ||
          !endpoints.includes(url.pathname) ||
          init.mode === "no-cors"
        )
          return fetch(path, init);
        const step = start(ctx, "http-client", symbol);
        return step.run(async () => {
          const headers = new Headers(init.headers);
          headers.set(
            "x-lens",
            ctx.trace + "." + step.s.id + "." + config.snapshot,
          );
          const response = await fetch(path, { ...init, headers });
          step.s.http = response.status;
          return response;
        });
      },
    };
  }

  return function action<T>(symbol: string, fn: (ctx: Scope) => T) {
    const step = start({ trace: crypto.randomUUID() }, "action", symbol);
    return step.run(() => fn(scope(step.ctx)));
  };
}
export type Scope = {
  run<T>(symbol: string, fn: (child: Scope) => T): T;
  request(symbol: string, path: string, init?: RequestInit): Promise<Response>;
};
