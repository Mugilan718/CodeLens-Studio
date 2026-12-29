import express from "express";
import { backend, type Backend } from "../../packages/sdk/server";
import type { Config } from "../../packages/sdk/shared";
export function store(
  config: Config,
  price: (lens: Backend, base: number) => number,
) {
  const app = express();
  const lens = backend(config, {
    "POST /api/cart": "server.ts#POST /api/cart",
    "POST /api/checkout": "server.ts#POST /api/checkout",
  });
  let count = 0;
  function saveCart() {
    return ++count;
  }
  app.use(lens.middleware);
  app.post("/api/cart", (_req, res) => {
    const items = lens.run("server.ts#store#saveCart", saveCart);
    lens.output("count", items);
    res.json({ count: items });
  });
  app.post("/api/checkout", (_req, res) => {
    const total = price(lens, 1000);
    lens.output("total", total);
    res.json({ total });
  });
  app.use(lens.errors);
  return app;
}
