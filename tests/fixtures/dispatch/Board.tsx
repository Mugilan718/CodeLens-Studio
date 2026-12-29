import React, { useEffect as useDispatchEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DispatchControl,
  ForwardedControl,
  ForwardedSubmit,
  StatusText,
  RenderStatus,
  ForwardedPanel,
} from "./Controls";

function Subscription({ lane }: { lane: string }) {
  useDispatchEffect(() => {
    queueMicrotask(() =>
      fetch("/api/dispatch?lane=effect-" + lane, { method: "POST" }),
    );
    return () => {
      void fetch("/api/dispatch?lane=cleanup-" + lane, { method: "POST" });
    };
  }, [lane]);
  React.useLayoutEffect(() => {
    document.title = "Subscribed " + lane;
    return () => {
      document.title = "Dispatch board";
    };
  }, [lane]);
  React.useInsertionEffect(() => {}, []);
  return <p>Subscribed {lane}</p>;
}

function Board() {
  const [count, setCount] = useState(0);
  const [mode, setMode] = useState<"timer" | "promise">("timer");
  const [enabled, setEnabled] = useState(true);
  const [lane, setLane] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  async function deliver(lane: string) {
    await fetch("/api/dispatch?lane=" + lane, { method: "POST" });
    setCount((n) => n + 1);
  }
  function later() {
    setTimeout((lane: string) => deliver(lane), 40, "timer");
  }
  function chain() {
    return Promise.resolve("promise")
      .then(deliver)
      .finally(() => queueMicrotask(() => setCount((n) => n + 1)));
  }
  function recover() {
    return Promise.reject(new Error("simulated"))
      .then(undefined, () => Promise.reject(new Error("retry")))
      .catch(() => deliver("recovered"));
  }
  function tick() {
    const interval = setInterval(() => {
      clearInterval(interval);
      requestAnimationFrame(() => deliver("frame"));
    }, 20);
  }
  const handlers = { recover };
  const eventProps = {
    get onClick() {
      return () => deliver("spread");
    },
    "data-dispatch": "present",
  };
  const forwardedProps = { onClick: () => deliver("component-spread") };
  const submitProps = { submit: () => deliver("submit-spread") };
  return (
    <main>
      <h1>Dispatch board</h1>
      <output>Completed {count}</output>
      <button onClick={() => setMode("promise")}>Switch mode</button>
      <button onClick={mode === "timer" ? later : chain}>Dispatch</button>
      <button onClick={handlers["recover"]}>Recover</button>
      <button onClick={tick}>Tick</button>
      <button onClick={() => setEnabled(false)}>Disable optional</button>
      <button onClick={enabled ? () => setCount((n) => n + 1) : undefined}>
        Optional
      </button>
      <button {...{ onClick: () => deliver("overridden") }} {...eventProps}>
        Spread dispatch
      </button>
      <button {...eventProps} onClick={() => deliver("explicit")}>
        Explicit override
      </button>
      <button {...eventProps} {...{ onClick: undefined }}>
        Disabled spread
      </button>
      <button onClick={() => setLane("a")}>Subscribe</button>
      <button onClick={() => setLane("b")}>Change subscription</button>
      <button onClick={() => setLane("")}>Unsubscribe</button>
      <ForwardedControl onClick={() => deliver("component-direct")}>
        Forward explicit callback
      </ForwardedControl>
      <ForwardedControl {...forwardedProps}>
        Forward spread callback
      </ForwardedControl>
      <ForwardedControl {...forwardedProps} onClick={undefined}>
        Disable forwarded callback
      </ForwardedControl>
      <DispatchControl {...{ dispatch: deliver }} />
      <ForwardedSubmit
        submit={() => deliver("submit-direct")}
        label="Submit directly"
      />
      <ForwardedSubmit {...submitProps} label="Submit through spread" />
      <StatusText formatLabel={() => "Dispatch ready"} />
      <button onClick={() => setShowPreview(true)}>Show render preview</button>
      {showPreview && (
        <>
          <RenderStatus renderLabel={() => "Render prop ready"} />
          <ForwardedPanel>
            {(value) => <p>Function child {value}</p>}
          </ForwardedPanel>
          <ForwardedPanel
            {...{ children: (value) => <p>Spread child {value}</p> }}
          />
          <ForwardedPanel children={(value) => <p>Explicit child {value}</p>} />
        </>
      )}
      {lane && <Subscription lane={lane} />}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Board />);
