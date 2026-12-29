import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { next } from "./next";
import "./style.css";

function TraceCounter() {
  const [count, setCount] = useState(0);

  function increment() {
    setCount(next(count));
  }

  return (
    <main>
      <h1>Trace Counter</h1>
      <p>Click the button to record an action and its helper call.</p>
      <button type="button" onClick={increment}>
        Count {count}
      </button>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<TraceCounter />);
