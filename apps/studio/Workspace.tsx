import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactElement,
} from "react";

type Pane = "explorer" | "inspector";
type Widths = Record<Pane, number>;

const storageKey = "codelens-workspace-widths";
const minimum = { explorer: 180, inspector: 260 };
const centerMinimum = 350;
const dividerWidth = 24;
const keyStep = 16;

function savedWidths(): Partial<Widths> {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return {
      explorer: Number.isFinite(saved?.explorer) ? saved.explorer : undefined,
      inspector: Number.isFinite(saved?.inspector)
        ? saved.inspector
        : undefined,
    };
  } catch {
    return {};
  }
}

function layout(
  width: number,
  preferred: Partial<Widths>,
  showExplorer: boolean,
) {
  const explorerMinimum = showExplorer ? minimum.explorer : 0;
  const available = Math.max(
    explorerMinimum + minimum.inspector,
    width - centerMinimum - (showExplorer ? 2 : 1) * dividerWidth,
  );
  const sideLimit = Math.floor(width * 0.42);
  const limit = (pane: Pane, value: number) =>
    Math.max(minimum[pane], Math.min(Math.round(value), sideLimit));
  let explorer = showExplorer
    ? limit("explorer", preferred.explorer ?? 230)
    : 0;
  let inspector = limit(
    "inspector",
    preferred.inspector ?? Math.max(285, Math.min(width * 0.27, 435)),
  );
  if (explorer + inspector > available) {
    const room = available - explorerMinimum - minimum.inspector;
    const growth = explorer + inspector - explorerMinimum - minimum.inspector;
    explorer =
      explorerMinimum +
      Math.round((room * (explorer - explorerMinimum)) / growth);
    inspector = available - explorer;
  }
  return {
    widths: { explorer, inspector },
    maximum: {
      explorer: limit("explorer", available - inspector),
      inspector: limit("inspector", available - explorer),
    },
  };
}

export function Workspace({
  showExplorer,
  children: [explorer, content, inspector],
}: {
  showExplorer: boolean;
  children: [ReactElement, ReactElement, ReactElement];
}) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const [preferred, setPreferred] = useState(savedWidths);
  useLayoutEffect(() => {
    const workspace = container.current!;
    const measure = () => setWidth(workspace.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    measure();
    return () => observer.disconnect();
  }, []);
  const { widths, maximum } = layout(width, preferred, showExplorer);
  function resize(pane: Pane, value: number, commit: boolean) {
    const next = {
      ...preferred,
      ...(showExplorer ? widths : { inspector: widths.inspector }),
      [pane]: value,
    };
    setPreferred(next);
    if (commit) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Resizing still works when browser storage is unavailable.
      }
    }
  }
  const columns = {
    "--explorer-width": widths.explorer + "px",
    "--inspector-width": widths.inspector + "px",
    "--workspace-center-min": centerMinimum + "px",
    "--workspace-divider-width": dividerWidth + "px",
  } as CSSProperties;

  return (
    <main
      className="workspace"
      data-explorer-open={showExplorer}
      ref={container}
      style={columns}
    >
      {explorer}
      {showExplorer && (
        <Divider
          pane="explorer"
          label="Source explorer"
          width={widths.explorer}
          max={maximum.explorer}
          resize={resize}
        />
      )}
      {content}
      <Divider
        pane="inspector"
        label="Source inspector"
        width={widths.inspector}
        max={maximum.inspector}
        resize={resize}
      />
      {inspector}
    </main>
  );
}

function Divider({
  pane,
  label,
  width,
  max,
  resize,
}: {
  pane: Pane;
  label: string;
  width: number;
  max: number;
  resize: (pane: Pane, width: number, commit: boolean) => void;
}) {
  const min = minimum[pane];
  const direction = pane === "explorer" ? 1 : -1;
  const drag = useRef<{ id: number; x: number; start: number; last: number }>(
    null,
  );
  const constrain = (value: number) =>
    Math.max(min, Math.min(Math.round(value), max));
  function commit(value: number) {
    const next = constrain(value);
    if (next !== width) resize(pane, next, true);
  }
  function move(event: PointerEvent<HTMLDivElement>, end: boolean) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const next = constrain(
      active.start + direction * (event.clientX - active.x),
    );
    if (end) {
      drag.current = null;
      if (next !== active.start || next !== active.last)
        resize(pane, next, true);
    } else if (next !== active.last) {
      active.last = next;
      resize(pane, next, false);
    }
  }
  function finish(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    drag.current = null;
    if (active.last !== active.start)
      resize(pane, constrain(active.last), true);
  }

  return (
    <div className="workspace-divider-rail">
      <div
        className="workspace-divider"
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-controls={"source-" + pane}
        aria-orientation="vertical"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width}
        aria-valuetext={width + " pixels"}
        title={
          "Resize " +
          label.toLowerCase() +
          " with the arrow keys or by dragging"
        }
        onKeyDown={(event) => {
          let next: number;
          switch (event.key) {
            case "ArrowLeft":
              next = width - direction * keyStep;
              break;
            case "ArrowRight":
              next = width + direction * keyStep;
              break;
            case "Home":
              next = min;
              break;
            case "End":
              next = max;
              break;
            default:
              return;
          }
          event.preventDefault();
          commit(next);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            x: event.clientX,
            start: width,
            last: width,
          };
        }}
        onPointerMove={(event) => move(event, false)}
        onPointerUp={(event) => move(event, true)}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
      />
      <button
        type="button"
        title={`Widen ${label.toLowerCase()}`}
        aria-label={`Widen ${label.toLowerCase()}`}
        aria-disabled={width === max}
        onClick={() => commit(width + keyStep)}
      >
        +
      </button>
      <button
        type="button"
        title={`Narrow ${label.toLowerCase()}`}
        aria-label={`Narrow ${label.toLowerCase()}`}
        aria-disabled={width === min}
        onClick={() => commit(width - keyStep)}
      >
        −
      </button>
    </div>
  );
}
