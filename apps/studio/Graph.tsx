import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useId,
} from "react";
import {
  Minus,
  Plus,
  Scan,
  Box,
  FileCode2,
  Activity,
  Play,
  Pause,
  Square,
  RotateCcw,
} from "lucide-react";
import type { Graph, Item, Span, Trace } from "../../packages/core/model";
import { orderSpans } from "./traceOrder";

const stepDuration = 900;
type Playback = {
  trace: Trace;
  steps: ReturnType<typeof orderSpans>;
  index: number;
  status: "playing" | "paused" | "finished";
};
export function Canvas({
  g,
  current,
  pick,
  onPlaybackStep,
  traces,
  sessionTitle,
}: {
  g: Graph;
  current: string;
  pick: (n: Item) => void;
  onPlaybackStep: (span: Span | undefined) => void;
  traces: Trace[];
  sessionTitle: (trace: Trace) => string;
}) {
  const [zoomOverride, set] = useState<number>(),
    [fit, setFit] = useState(1),
    [all, toggle] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const sequence = useRef<HTMLOListElement>(null);
  const playControl = useRef<HTMLButtonElement>(null);
  const arrow = useId();
  const [traceChoice, setTraceChoice] = useState("");
  const [replay, setReplay] = useState<Playback>();
  const chosenTrace =
    traceChoice === "static"
      ? undefined
      : (traces.find((item) => item.id === traceChoice) ?? traces[0]);
  const playback =
    replay && traces.some((item) => item.id === replay.trace.id)
      ? replay
      : undefined;
  const trace = playback?.trace ?? chosenTrace;
  const ordered = playback?.steps ?? orderSpans(trace?.spans ?? []);
  const playing = playback?.status === "playing";
  const step = playback && ordered[playback.index];
  useLayoutEffect(() => {
    onPlaybackStep(step);
  }, [step, onPlaybackStep]);
  useLayoutEffect(() => () => onPlaybackStep(undefined), [onPlaybackStep]);
  function selectItem(item: Item) {
    setReplay(undefined);
    pick(item);
  }
  useEffect(() => {
    if (!playback || playback.status !== "playing") return;
    const timer = window.setTimeout(() => {
      setReplay((current) => {
        if (current !== playback) return current;
        return current.index + 1 < current.steps.length
          ? { ...current, index: current.index + 1 }
          : { ...current, status: "finished" };
      });
    }, stepDuration);
    return () => window.clearTimeout(timer);
  }, [playback]);
  function togglePlayback() {
    if (playback && playback.status !== "finished") {
      setReplay({ ...playback, status: playing ? "paused" : "playing" });
    } else if (trace && ordered.length) {
      setReplay({ trace, steps: ordered, index: 0, status: "playing" });
    }
  }
  const nodesById = new Map(g.nodes.map((node) => [node.id, node]));
  const symbolOrder = new Map<string, number>();
  const fileOrder = new Map<string, number>();
  const spansById = new Map(ordered.map((span) => [span.id, span]));
  const parent = step?.parent ? spansById.get(step.parent) : undefined;
  ordered.forEach((span, index) => {
    const path = nodesById.get(span.symbol)?.ref?.path;
    if (!symbolOrder.has(span.symbol)) symbolOrder.set(span.symbol, index + 1);
    if (path && !fileOrder.has(path)) fileOrder.set(path, index + 1);
  });
  const rank = (map: Map<string, number>, id: string) =>
    map.get(id) ?? Number.MAX_SAFE_INTEGER;
  const width = Object.keys(g.files).length === 1 ? 328 : 650;
  const zoom = zoomOverride ?? fit;
  useEffect(() => {
    const viewport = box.current;
    if (!viewport) return;
    const resize = () =>
      setFit(Math.max(0.72, Math.min(1, viewport.clientWidth / width)));
    const observer = new ResizeObserver(resize);
    resize();
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [width]);
  const routeFiles = new Set(
    g.nodes.flatMap((n) => (n.kind === "route" && n.ref ? [n.ref.path] : [])),
  );
  const filePriority = (file: string) =>
    /\.[jt]sx$/.test(file) ? 0 : routeFiles.has(file) ? 1 : 2;
  const files = Object.keys(g.files).sort(
    (a, b) =>
      rank(fileOrder, a) - rank(fileOrder, b) ||
      filePriority(a) - filePriority(b) ||
      a.localeCompare(b),
  );
  const active = nodesById.get(step?.symbol ?? current)?.ref?.path;
  const offset = Math.max(0, Math.floor(files.indexOf(active || "") / 30) * 30);
  const positions = new Map<string, { x: number; y: number }>();
  let nextRow = 36;
  let rowHeight = 0;
  const visibleFiles = files.slice(offset, offset + 30);
  const parentPath = parent && nodesById.get(parent.symbol)?.ref?.path;
  if (parentPath && !visibleFiles.includes(parentPath))
    visibleFiles.unshift(parentPath);
  const cards = visibleFiles.map((file, i) => {
    const col = i % 2,
      x = 38 + col * 318,
      y = nextRow;
    const nodes = g.nodes
      .filter(
        (n) =>
          n.ref?.path === file &&
          (all ||
            n.label !== "callback" ||
            n.id === current ||
            symbolOrder.has(n.id)),
      )
      .sort(
        (a, b) =>
          Number(b.kind === "file") - Number(a.kind === "file") ||
          rank(symbolOrder, a.id) - rank(symbolOrder, b.id) ||
          a.ref!.start - b.ref!.start ||
          a.ref!.column - b.ref!.column,
      );
    nodes.forEach((n, k) => positions.set(n.id, { x, y: y + 22 + k * 38 }));
    rowHeight = Math.max(rowHeight, nodes.length * 38);
    if (col === 1 || i === visibleFiles.length - 1) {
      nextRow += rowHeight + 52;
      rowHeight = 0;
    }
    return { x, y, file, nodes, number: files.indexOf(file) + 1 };
  });
  const observed = new Map<
    string,
    {
      from: string;
      to: string;
      kind: "observed";
      inferred: false;
      status: Span["status"];
    }
  >();
  for (const span of ordered) {
    const parent = span.parent && spansById.get(span.parent);
    if (parent) {
      const key = JSON.stringify([parent.symbol, span.symbol]);
      const previous = observed.get(key)?.status;
      const status =
        previous === "error" || span.status === "error"
          ? "error"
          : previous === "incomplete" || span.status === "incomplete"
            ? "incomplete"
            : "ok";
      observed.set(key, {
        from: parent.symbol,
        to: span.symbol,
        kind: "observed",
        inferred: false,
        status,
      });
    }
  }
  const links = [
    ...g.edges.filter(
      (edge) =>
        edge.kind !== "defines" &&
        !observed.has(JSON.stringify([edge.from, edge.to])),
    ),
    ...observed.values(),
  ];
  useEffect(() => {
    const el = box.current?.querySelector(".chosen") as HTMLElement;
    if (el && !step) el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current, step]);
  useEffect(() => {
    if (!step) return;
    for (const [viewport, selector] of [
      [box.current, ".playback-node"],
      [sequence.current, '[aria-current="step"]'],
    ] as const) {
      const item = viewport?.querySelector(selector);
      if (!viewport || !item) continue;
      const area = viewport.getBoundingClientRect();
      const bounds = item.getBoundingClientRect();
      const left =
        bounds.left < area.left
          ? bounds.left - area.left
          : Math.max(0, bounds.right - area.right);
      const top =
        bounds.top < area.top
          ? bounds.top - area.top
          : Math.max(0, bounds.bottom - area.bottom);
      viewport.scrollBy({ left, top });
    }
  }, [step, zoom]);
  const height = nextRow;
  return (
    <section
      className={
        "canvas" + (trace ? " has-trace" : "") + (playback ? " replaying" : "")
      }
    >
      <div className="tools">
        <span className="canvas-name">
          <Box aria-hidden="true" /> Modules
        </span>
        <div className="graph-playback">
          {traces.length > 0 && (
            <select
              className="graph-session"
              aria-label="Map trace"
              value={
                traceChoice === "static"
                  ? "static"
                  : traceChoice && trace?.id === traceChoice
                    ? traceChoice
                    : ""
              }
              onChange={(e) => {
                setReplay(undefined);
                setTraceChoice(e.target.value);
              }}
            >
              <option value="">Latest trace</option>
              <option value="static">Static layout</option>
              {traces.map((item) => (
                <option key={item.id} value={item.id}>
                  {sessionTitle(item)}
                </option>
              ))}
            </select>
          )}
          <div className="playback-controls">
            <button
              className="playback-toggle"
              ref={playControl}
              onClick={togglePlayback}
              disabled={!ordered.length}
              title={
                !ordered.length ? "Select a recorded trace to play" : undefined
              }
            >
              {playing ? (
                <Pause aria-hidden="true" />
              ) : playback?.status === "finished" ? (
                <RotateCcw aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              {playing
                ? "Pause"
                : playback?.status === "paused"
                  ? "Resume"
                  : playback?.status === "finished"
                    ? "Replay"
                    : "Play trace"}
            </button>
            {playback && (
              <button
                aria-label="Stop playback"
                title="Stop playback"
                onClick={() => {
                  setReplay(undefined);
                  playControl.current?.focus();
                }}
              >
                <Square aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <div className="graph-options">
          <div className="zoom-controls">
            <button
              onClick={() => set(Math.max(0.4, zoom - 0.1))}
              aria-label="Zoom out"
            >
              <Minus />
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              aria-label="Zoom in"
              onClick={() => set(Math.min(2, zoom + 0.1))}
            >
              <Plus />
            </button>
            <button aria-label="Fit graph" onClick={() => set(undefined)}>
              <Scan />
            </button>
          </div>
          <button
            className="callback-toggle"
            aria-pressed={all}
            onClick={() => toggle(!all)}
          >
            {all ? "Hide callbacks" : "Show callbacks"}
          </button>
        </div>
      </div>
      {trace && (
        <div
          className="execution-order"
          role="group"
          aria-label="Recorded execution order"
        >
          <span className="execution-caption">
            <Activity aria-hidden="true" /> Recorded order
          </span>
          <ol
            ref={sequence}
            title="Parent spans come first. Concurrent spans can overlap."
          >
            {ordered.map((span, index) => {
              const item = nodesById.get(span.symbol);
              return (
                <li key={span.id}>
                  <button
                    disabled={!item}
                    onClick={() => item && selectItem(item)}
                    aria-description={
                      span.status === "ok"
                        ? "Succeeded"
                        : span.status === "error"
                          ? "Failed"
                          : "Incomplete"
                    }
                    aria-pressed={!playback && item?.id === current}
                    aria-current={step?.id === span.id ? "step" : undefined}
                    data-status={span.status}
                    title={item?.id ?? span.symbol}
                  >
                    <span>{index + 1}</span>
                    {item?.label ?? span.symbol}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <div className={playback ? "playback-status" : "sr-only"} role="status">
        {playback &&
          `${playback.status === "finished" ? "Replay complete" : playback.status === "paused" ? "Paused" : "Playing"} · Step ${playback.index + 1} of ${ordered.length}`}
      </div>
      <div
        ref={box}
        className="pan"
        role="region"
        aria-label="Architecture graph"
        tabIndex={0}
        onPointerDown={(e) => {
          if (
            e.button !== 0 ||
            (e.target as Element).closest("button, .map-connection")
          )
            return;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.scrollBy(-e.movementX, -e.movementY);
        }}
      >
        <div style={{ width: width * zoom, height: height * zoom }}>
          <div
            style={{
              transform: "scale(" + zoom + ")",
              transformOrigin: "top left",
              width,
              height,
              position: "relative",
            }}
          >
            <svg width={width} height={height} className="paths">
              <defs>
                <marker
                  id={arrow}
                  markerWidth="7"
                  markerHeight="7"
                  refX="5"
                  refY="3"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M0 0 L6 3 L0 6 Z" fill="context-stroke" />
                </marker>
              </defs>
              {links.map(({ from, to, kind, ...link }, i) => {
                const a = positions.get(from),
                  b = positions.get(to);
                if (!a || !b || (from === to && kind !== "observed"))
                  return null;
                const inferred = "inferred" in link && link.inferred,
                  same = a.x === b.x,
                  dir = same ? (a.x === 38 ? -1 : 1) : a.x < b.x ? 1 : -1;
                const x = a.x + (dir === 1 ? 246 : 0),
                  end = b.x + ((same ? dir : -dir) === 1 ? 246 : 0);
                const path =
                  from === to
                    ? `M${x} ${a.y - 5} C${x + dir * 48} ${a.y - 22},${x + dir * 48} ${a.y + 22},${x} ${a.y + 5}`
                    : `M${x} ${a.y} C${x + dir * 40} ${a.y},${end + (same ? dir : -dir) * 40} ${b.y},${end} ${b.y}`;
                const observed = kind === "observed";
                const activeConnection =
                  observed && parent?.symbol === from && step?.symbol === to;
                const status = activeConnection
                  ? step?.status
                  : "status" in link
                    ? link.status
                    : undefined;
                const selected = current === from || current === to;
                const label =
                  (nodesById.get(from)?.label ?? from) +
                  " → " +
                  (nodesById.get(to)?.label ?? to) +
                  " · " +
                  kind +
                  (status === "error"
                    ? " · failed span"
                    : status === "incomplete"
                      ? " · incomplete span"
                      : "");
                const destination = nodesById.get(to)!;
                return (
                  <g
                    key={i}
                    className={
                      "map-connection" +
                      (observed ? " observed-thread" : "") +
                      (activeConnection ? " playback-connection" : "")
                    }
                    tabIndex={0}
                    data-status={status}
                    role="button"
                    aria-label={label}
                    onClick={() => selectItem(destination)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        selectItem(destination);
                      }
                    }}
                  >
                    {observed && (
                      <path
                        className="thread-halo"
                        d={path}
                        aria-hidden="true"
                      />
                    )}
                    <path
                      className={`graph-link ${observed ? "observed" : inferred ? "inferred" : selected ? "selected" : ""}`}
                      d={path}
                      markerEnd={`url(#${arrow})`}
                      aria-hidden="true"
                    />
                    {observed && !playback && (
                      <path
                        className="trace-flow"
                        d={path}
                        aria-hidden="true"
                      />
                    )}
                    {activeConnection && playing && (
                      <path
                        key={step?.id}
                        className="playback-spark"
                        d={path}
                        pathLength={100}
                        aria-hidden="true"
                      />
                    )}
                    <path
                      className="link-spark"
                      d={path}
                      pathLength={100}
                      aria-hidden="true"
                    />
                    <path className="link-hit" d={path} aria-hidden="true">
                      <title>{label}</title>
                    </path>
                  </g>
                );
              })}
            </svg>
            {cards.map(({ x, y, file, nodes, number }) => (
              <div key={file} className="card" style={{ left: x, top: y }}>
                {nodes.map((n, k) => (
                  <button
                    key={n.id}
                    title={n.id}
                    onClick={() => selectItem(n)}
                    data-playback-status={
                      n.id === step?.symbol ? step.status : undefined
                    }
                    aria-pressed={n.id === current}
                    className={
                      (k ? "" : "file ") +
                      (!playback && n.id === current ? "chosen" : "") +
                      (n.id === step?.symbol ? " playback-node" : "")
                    }
                  >
                    {k ? (
                      <span className={n.kind} aria-hidden="true">
                        {n.kind === "route" ? (
                          "↗"
                        ) : n.kind === "component" ? (
                          <Box />
                        ) : (
                          "ƒ"
                        )}
                      </span>
                    ) : (
                      <FileCode2 aria-hidden="true" />
                    )}
                    <b>{n.label}</b>
                    <small
                      className={
                        k && symbolOrder.has(n.id) ? "step-chip" : undefined
                      }
                      title={
                        k && symbolOrder.has(n.id)
                          ? "First observed step"
                          : undefined
                      }
                    >
                      {k
                        ? symbolOrder.has(n.id)
                          ? "#" + symbolOrder.get(n.id)
                          : "L" + n.ref?.start
                        : String(number).padStart(2, "0") +
                          " · " +
                          (/sx$/.test(file)
                            ? "UI"
                            : routeFiles.has(file)
                              ? "API"
                              : "Module")}
                    </small>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <footer>
        <span className="legend static">Static</span>
        <span className="legend inferred">Inferred</span>
        <span className="legend observed">Last trace</span>
        {ordered.some((span) => span.status === "error") && (
          <span className="legend failed">Failed span</span>
        )}
        {ordered.some((span) => span.status === "incomplete") && (
          <span className="legend incomplete">Incomplete span</span>
        )}
        <span className="pan-hint">
          {files.length > 30
            ? "Showing 30 files around selection"
            : "Drag or use arrow keys to pan"}
        </span>
      </footer>
    </section>
  );
}
