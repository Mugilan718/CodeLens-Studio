import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Plugin } from "vite";
import type { Config } from "./shared";
import type { Graph } from "../core/model";
import { moduleId, transform } from "./transform";
declare const __LENS_RUNTIME__: string;

export function codeLens(
  options: { configFile?: string; endpoints?: string[] } = {},
): Plugin {
  const filename = options.configFile || process.env.LENS_CONFIG;
  const endpoints = options.endpoints || [];
  let conf: Config,
    root: string,
    url: string,
    plan: Graph,
    enabled = false;
  const route = "/__codelens";
  const relative = (file: string) =>
    path.relative(root, file).split(path.sep).join("/");
  function configMatches(file: string, hash: string) {
    try {
      const inside = path.resolve(root, file);
      if (
        relative(inside) !== file ||
        file === ".." ||
        file.startsWith("../") ||
        path.isAbsolute(file)
      )
        return false;
      const real = fs.realpathSync(inside);
      return (
        relative(real) === file &&
        fs.statSync(real).size <= 128 * 1024 &&
        createHash("sha256")
          .update(fs.readFileSync(real, "utf8"))
          .digest("hex") === hash
      );
    } catch {
      return false;
    }
  }
  return {
    name: "codelens:development",
    enforce: "pre",
    apply: "serve",
    configResolved(c) {
      enabled = false;
      if (!filename || c.isProduction) return;
      conf = JSON.parse(fs.readFileSync(filename, "utf8"));
      ({ root, url, plan } = JSON.parse(
        fs.readFileSync(filename + ".plan", "utf8"),
      ));
      if (
        !/^http:\/\/127\.0\.0\.1:\d+$/.test(conf.collector) ||
        !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url) ||
        fs.realpathSync(c.root) !== root ||
        conf.snapshot !== conf.project + "-" + plan.id.slice(0, 24)
      )
        throw Error(
          "CodeLens: analyze this Vite root with a loopback origin and update LENS_CONFIG.",
        );
      if (
        c.server.host === true ||
        (typeof c.server.host === "string" &&
          !["127.0.0.1", "localhost", "::1"].includes(c.server.host))
      )
        throw Error("CodeLens requires a loopback-only Vite server.");
      c.server.fs.deny.push(
        "**/.data/**",
        "**/.data-test-*/**",
        "**/*.sqlite",
        "**/*.json.plan",
        "**/" + path.basename(filename),
      );
      if (
        Object.entries(plan.configHashes ?? {}).some(
          ([file, hash]) => !configMatches(file, hash),
        )
      ) {
        c.logger.warn(
          "CodeLens paused after a TypeScript config change. Reanalyze, update LENS_CONFIG and restart Vite.",
        );
        return;
      }
      enabled = true;
    },
    configureServer(server) {
      if (!enabled) return;
      const configs = plan.configHashes ?? {};
      server.watcher.on("all", (event, file) => {
        if (
          enabled &&
          (event === "change" || event === "unlink") &&
          Object.hasOwn(configs, relative(file))
        ) {
          enabled = false;
          server.config.logger.warn(
            "CodeLens paused after a TypeScript config change. Reanalyze, update LENS_CONFIG and restart Vite.",
          );
        }
      });
      server.middlewares.use(async (req, res, next) => {
        if (req.url !== route + "/ingest") return next();
        res.setHeader("Cache-Control", "no-store");
        const fail = (status: number) => {
          res.statusCode = status;
          res.end();
        };
        if (
          !enabled ||
          req.method !== "POST" ||
          req.headers.host !== new URL(url).host ||
          req.headers.origin !== url ||
          req.headers["content-type"] !== "application/json"
        )
          return fail(403);
        try {
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 65536) return fail(413);
            chunks.push(chunk);
          }
          const received = await fetch(conf.collector + "/ingest", {
            method: "POST",
            headers: {
              Authorization: "Bearer " + conf.token,
              "Content-Type": "application/json",
              Origin: url,
            },
            body: Buffer.concat(chunks),
            signal: AbortSignal.timeout(2000),
            redirect: "error",
          });
          fail(received.status);
        } catch {
          fail(503);
        }
      });
    },
    resolveId(id) {
      if (id === moduleId && conf) return "\0" + moduleId;
    },
    load(id) {
      if (id === "\0" + moduleId && conf)
        return (
          __LENS_RUNTIME__ +
          "\nexport const lens=automatic(" +
          JSON.stringify({
            collector: route,
            project: conf.project,
            snapshot: conf.snapshot,
            token: "local",
          }) +
          "," +
          JSON.stringify(endpoints) +
          ");"
        );
    },
    handleHotUpdate({ file, server }) {
      if (enabled && Object.hasOwn(plan.hashes, relative(file))) {
        enabled = false;
        server.config.logger.warn(
          "CodeLens paused after source change. Reanalyze, update LENS_CONFIG and restart Vite.",
        );
      }
    },
    transform(code, id, opts) {
      if (!enabled || opts?.ssr || id.includes("?") || id.includes("\0"))
        return;
      const file = relative(id);
      if (!Object.hasOwn(plan.hashes, file)) return;
      if (
        createHash("sha256").update(code).digest("hex") !== plan.hashes[file]
      ) {
        this.warn(
          "CodeLens skipped changed source: " +
            file +
            ". Reanalyze or place codeLens first.",
        );
        return;
      }
      const result = transform(code, file, plan);
      if (result) {
        this.info(
          "CodeLens: " + result.count + " instrumented sites in " + file,
        );
        return { code: result.code, map: result.map.toString() };
      }
    },
  };
}
