import React, { useState } from "react";
import { increment } from "./math";
export function Counter() {
  const [count, setCount] = useState(0);
  function advance() {
    setCount(increment(count));
  }
  return <button onClick={advance}>Next {count}</button>;
}
