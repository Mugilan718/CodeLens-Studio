import express from "express";
import { guide, provider } from "./guide";
import { randomUUID } from "node:crypto";
import type { Store } from "./store";
export function api(store: Store, port: number) {
  const app = express(),
    key = randomUUID(),
    host = "127.0.0.1:" + port;
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    });
    if (req.headers.host !== host) return res.sendStatus(403);
    const origin = req.headers.origin;
    if (req.path === "/ingest") {
      if (origin && !store.list().some((s) => s.url === origin))
        return res.sendStatus(403);
      if (origin)
        res.set({
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Headers": "authorization,content-type",
          "Access-Control-Allow-Methods": "POST",
        });
      if (req.method === "OPTIONS") return res.sendStatus(204);
    } else if (origin && origin !== "http://" + host)
      return res.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: "64kb", inflate: false }));
  app.post("/ingest", (req, res) => {
    try {
      store.ingest(
        req.get("authorization")?.replace(/^Bearer /, "") || "",
        req.headers.origin,
        req.body,
      );
      res.sendStatus(204);
    } catch {
      res.sendStatus(403);
    }
  });
  app.get("/session", (req, res) => {
    if (req.get("X-Studio") !== "local") return res.sendStatus(403);
    res.json({ key });
  });
  app.use("/api", (req, res, next) => {
    if (req.get("authorization") !== "Bearer " + key)
      return res.sendStatus(403);
    next();
  });
  const generation = randomUUID();
  app.get("/api/state", (req, res) => {
    const row = store.db
      .prepare(
        "SELECT total_changes() AS count, data_version AS version FROM pragma_data_version",
      )
      .get()!;
    const revision = generation + "-" + row.count + "-" + row.version;
    if (req.query.since === revision) return res.sendStatus(204);
    res.json({ ...store.state(), revision, modelUrl: provider()?.url });
  });
  app.get("/api/graph/:id", (req, res) => res.json(store.graph(req.params.id)));
  app.post("/api/guide", async (req, res) => {
    if (req.body.consent !== true || !provider()) return res.sendStatus(403);
    const facts = await guide(store.graph(req.body.snapshot), req.body.symbol);
    res.json({ facts });
  });
  app.post("/api/record/:id", (req, res) => {
    store.db
      .prepare("UPDATE snapshots SET recording=? WHERE id=?")
      .run(req.body.enabled === true ? 1 : 0, req.params.id);
    res.sendStatus(204);
  });
  app.post("/api/compare", (req, res) =>
    res.json(store.diff(req.body.a, req.body.b)),
  );
  app.get("/api/compare/:id", (req, res) => {
    const r = store.db
      .prepare("SELECT * FROM comparisons WHERE id=?")
      .get(req.params.id)!;
    res.json({ ...r, rows: JSON.parse(String(r.rows)) });
  });
  for (const [name, col] of Object.entries({
    projects: "project",
    traces: "id",
    comparisons: "id",
    snapshots: "id",
  })) {
    app.delete("/api/" + name + "/:id", (req, res) => {
      store.db
        .prepare("DELETE FROM " + name + " WHERE " + col + "=?")
        .run(String(req.params.id));
      res.sendStatus(204);
    });
  }
  app.use(express.static("apps/studio/dist"));
  app.use(
    (
      _e: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      void _next;
      res.status(400).json({
        error:
          "Cannot process request. Check saved sessions and local database.",
      });
    },
  );
  return app;
}
