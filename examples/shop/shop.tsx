import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { browser, type Scope } from "../../packages/sdk/browser";
import "./shop.css";
const action = browser(await (await fetch("/lens-config")).json(), [
  "/api/cart",
  "/api/checkout",
]);
async function cartService(ctx: Scope, path: string) {
  return ctx.run("shop.tsx#cartService", async (child) => {
    const r = await child.request("shop.tsx#cartService", path, {
      method: "POST",
    });
    if (!r.ok) throw Error("Could not process order");
    return r.json();
  });
}
function Shop() {
  const [message, set] = useState("One sample item • No payment");
  function add() {
    return action("shop.tsx#Shop#add", async (ctx) => {
      const result = await cartService(ctx, "/api/cart");
      set("Cart · " + result.count + " items");
    }).catch(() => set("Cart unavailable"));
  }
  function checkout() {
    return action("shop.tsx#Shop#checkout", async (ctx) => {
      const result = await cartService(ctx, "/api/checkout");
      set("Total ₹" + result.total);
    }).catch(() => set("Checkout unavailable"));
  }
  return (
    <main>
      <small>FIELD SUPPLY　/　SAMPLE STORE</small>
      <div className="product">
        <div className="book">
          FIELD
          <br />
          NOTES
          <br />
          <small>01 / 96 PAGES</small>
        </div>
      </div>
      <h1>Trail notebook</h1>
      <p>₹1,000　·　Forest green</p>
      <button onClick={add}>Add to cart</button>
      <button onClick={checkout}>Checkout fixed basket</button>
      <p role="status">{message}</p>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Shop />);
