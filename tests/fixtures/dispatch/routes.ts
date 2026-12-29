import express from "express";
export function routes() {
  const app = express();
  app.post("/api/dispatch", async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    res.sendStatus(202);
  });
  return app;
}
