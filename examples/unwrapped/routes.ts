import express from "express";
export function routes() {
  const app = express();
  app.post("/api/parcels", async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    res.sendStatus(201);
  });
  app.get("/public", (_req, res) => res.sendStatus(200));
  return app;
}
