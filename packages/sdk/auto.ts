import { browser, type Scope } from "./browser";
import type { Config } from "./shared";
import { isRenderProp } from "../core/jsx";

// This binding exists only during the synchronous part of a call. Transformed
// functions take a lexical copy before their first await.
export function automatic(
  config: Config,
  endpoints: string[],
  deliver?: Parameters<typeof browser>[2],
) {
  const action = browser(config, endpoints, deliver);
  let frame: Scope | undefined;
  function enter<T>(scope: Scope, fn: () => T) {
    const parent = frame;
    frame = scope;
    try {
      return fn();
    } finally {
      frame = parent;
    }
  }
  type CallbackMode = "dom" | "event-prop" | "callback-prop" | "render";
  type Callable = (...args: never[]) => unknown;
  const cache = new WeakMap<Callable, Map<string, Callable>>();
  const wrappedHandlers = new WeakMap<
    object,
    { id: string; original: Callable; mode: CallbackMode }
  >();
  function wrapHandler<T>(id: string, fn: T, mode: CallbackMode): T {
    if (typeof fn !== "function") return fn;
    const existing = wrappedHandlers.get(fn);
    // A general callback can become a DOM event handler after a rename.
    // Keep the source binding where the callback originally entered JSX.
    if (
      existing &&
      !(
        existing.mode === "callback-prop" &&
        (mode === "dom" || mode === "render")
      )
    )
      return fn;
    const key = existing?.original ?? (fn as Callable);
    const symbol = mode === "render" ? id : (existing?.id ?? id);
    let byId = cache.get(key);
    if (!byId) {
      byId = new Map();
      cache.set(key, byId);
    }
    const slot = mode + ":" + symbol;
    if (!byId.has(slot)) {
      const wrapped = new Proxy(key, {
        apply(target, receiver, args) {
          const apply = () => Reflect.apply(target, receiver, args);
          const invoke = (scope: Scope) =>
            scope.run(symbol, (child) => enter(child, apply));
          if (mode === "render")
            return frame
              ? frame.run(symbol, (child) => enter(child, apply))
              : action(symbol, (scope) => enter(scope, apply));
          if (mode !== "dom" && frame) return invoke(frame);
          return mode === "callback-prop" ? apply() : action(symbol, invoke);
        },
      });
      byId.set(slot, wrapped);
      wrappedHandlers.set(wrapped, { id: symbol, original: key, mode });
    }
    return byId.get(slot) as T;
  }
  function handler<T>(id: string, fn: T): T {
    return wrapHandler(id, fn, "dom");
  }
  function prop<T>(id: string, fn: T, requiresScope = false): T {
    return wrapHandler(id, fn, requiresScope ? "callback-prop" : "event-prop");
  }
  function render<T>(id: string, fn: T): T {
    return wrapHandler(id, fn, "render");
  }
  function spread<T>(
    id: string,
    props: T,
    custom = false,
    renderId?: string,
  ): T {
    // CopyDataProperties reads enumerable getters once and preserves symbols.
    const copy = { ...props } as Record<string, unknown>;
    for (const name of Object.keys(copy)) {
      if (renderId && isRenderProp(name))
        copy[name] = render(renderId, copy[name]);
      else if (/^on[A-Z]/.test(name))
        copy[name] = custom ? prop(id, copy[name]) : handler(id, copy[name]);
      else if (custom && !/^(key|ref|children)$/.test(name))
        copy[name] = prop(id, copy[name], true);
    }
    return copy as T;
  }
  function effect<T>(setupId: string, cleanupId: string, setup: T): T {
    if (typeof setup !== "function") return setup;
    return function (this: unknown, ...args: unknown[]) {
      const cleanup = action(setupId, (scope) =>
        enter(scope, () => Reflect.apply(setup, this, args)),
      );
      if (typeof cleanup !== "function") return cleanup;
      return function (this: unknown, ...args: unknown[]) {
        return action(cleanupId, (scope) =>
          enter(scope, () => Reflect.apply(cleanup, this, args)),
        );
      };
    } as T;
  }
  function call<T extends unknown[], R>(
    scope: Scope | undefined,
    id: string,
    fn: (...args: T) => R,
  ) {
    if (!scope) return fn;
    return (...args: T) =>
      scope.run(id, (child) => enter(child, () => fn(...args)));
  }
  function request(
    scope: Scope | undefined,
    id: string,
    ...args: Parameters<typeof fetch>
  ) {
    if (!scope || typeof args[0] !== "string" || args[1] === null)
      return fetch(...args);
    try {
      if (!endpoints.includes(new URL(args[0], location.href).pathname))
        return fetch(...args);
    } catch {
      return fetch(...args);
    }
    return scope.request(id, args[0], args[1]);
  }
  function callback<T>(scope: Scope | undefined, id: string, fn: T): T {
    if (!scope || typeof fn !== "function") return fn;
    const captured = scope;
    return function (this: unknown, ...args: unknown[]) {
      return captured.run(id, (child) =>
        enter(child, () => Reflect.apply(fn, this, args)),
      );
    } as T;
  }
  function promise(
    scope: Scope | undefined,
    receiver: Promise<unknown>,
    method: "then" | "catch" | "finally",
    ids: string[],
  ) {
    const fn = receiver[method];
    return (...args: unknown[]) =>
      Reflect.apply(
        fn,
        receiver,
        scope && fn === Promise.prototype[method] && receiver instanceof Promise
          ? args.map((arg, i) => (ids[i] ? callback(scope, ids[i], arg) : arg))
          : args,
      );
  }
  return {
    handler,
    prop,
    render,
    spread,
    effect,
    call,
    request,
    callback,
    promise,
    current: () => frame,
  };
}
