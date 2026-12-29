import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { nextCount } from "./counts";
function Desk() {
  const [items, setItems] = useState(0);
  async function receive() {
    await Promise.resolve();
    const response = await fetch("/api/parcels", { method: "POST" });
    if (response.ok) setItems((old) => old + 1);
  }
  function local() {
    setItems(nextCount(items));
  }
  return (
    <main>
      <h1>Parcel desk</h1>
      <p>Received {items}</p>
      <button onClick={receive}>Receive</button>
      <button onClick={local}>Local</button>
      <button onClick={() => fetch("/api/parcels", { method: "POST" })}>
        Repeat
      </button>
      <button onClick={() => fetch("/public")}>Public</button>
      <button
        onClick={() => {
          throw new TypeError("Invalid parcel");
        }}
      >
        Fail
      </button>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Desk />);
