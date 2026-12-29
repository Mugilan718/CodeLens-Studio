import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ScanLine,
  Network,
  Activity,
  GitCompareArrows,
  FolderOpen,
  Search,
  ChevronRight,
  ExternalLink,
  Trash2,
  Code2,
  Download,
  FileCode2,
  PanelLeft,
  CircleHelp,
  Moon,
  Sun,
} from "lucide-react";
import hljs from "highlight.js/lib/core";
import ts from "highlight.js/lib/languages/typescript";
import "highlight.js/styles/github-dark.css";
import "./style.css";
import "./light.css";
import { LocalGuide } from "./LocalGuide";
import { Changes } from "./Changes";
import { GitBranch } from "lucide-react";
import { Canvas } from "./Graph";
import { SourceFiles } from "./SourceFiles";
import { SourceCopy } from "./SourceCopy";
import { ProjectSetup } from "./ProjectSetup";
import { Help } from "./Help";
import { Workspace } from "./Workspace";
import { recordedValue, spanLabel as label } from "./traceFormat";
import { isImportedProject, webDemo, webDemoRequest } from "./webDemo";
import { BrowserPreview, ProjectImport } from "./BrowserProject";
import {
  assemble,
  type Graph,
  type Ref,
  type Snapshot,
  type Item,
  type Trace,
  type Comparison,
  type Span,
} from "../../packages/core/model";
hljs.registerLanguage("ts", ts);
let key = "";
async function request(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  if (webDemo) return webDemoRequest(path, body, method);
  if (!key)
    key = (
      await (
        await fetch("/session", { headers: { "X-Studio": "local" } })
      ).json()
    ).key;
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    key = "";
    throw Error("Studio request failed. Refresh or check the collector.");
  }
  return r.status === 204 ? null : r.json();
}
const tabs = ["Architecture", "Live trace", "Compare", "Projects", "Changes"];
const helpTab = tabs.length;
const icons = [Network, Activity, GitCompareArrows, FolderOpen, GitBranch];
const short = (s: string) => s.slice(-7);
const value = (s: Span) => `${recordedValue(s)} · ${s.ms.toFixed(1)} ms`;
const spokenSource = ({ path, start, end }: Ref) =>
  `${path}, ${start === end ? `line ${start}` : `lines ${start} through ${end}`}`;
type Theme = "dark" | "light";
const themeKey = "codelens-studio-theme";
const narrowWorkspace = matchMedia("(max-width: 960px)");
function savedTheme(): Theme {
  try {
    return localStorage.getItem(themeKey) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}
const initialTheme = savedTheme();
document.documentElement.dataset.theme = initialTheme;
function App() {
  const [theme, setTheme] = useState(initialTheme);
  const nextTheme = theme === "dark" ? "light" : "dark";
  function toggleTheme() {
    document.documentElement.dataset.theme = nextTheme;
    setTheme(nextTheme);
    try {
      localStorage.setItem(themeKey, nextTheme);
    } catch {
      // The current tab can still switch themes when browser storage is unavailable.
    }
  }
  const [data, update] = useState<{
    projects: Snapshot[];
    sessions: Trace[];
    saved: Comparison[];
    modelUrl?: string;
  }>({ projects: [], sessions: [], saved: [] });
  const [id, choose] = useState(""),
    [tab, go] = useState(0),
    [q, search] = useState(""),
    [notice, warn] = useState(""),
    [offline, down] = useState(false);
  const [g, graph] = useState<Graph>(),
    [current, select] = useState(""),
    [step, inspect] = useState<Span>(),
    [tid, session] = useState("");
  const [playbackSpan, followPlayback] = useState<Span>();
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [setupRequested, setSetupRequested] = useState(false);
  const showHelp = tab === helpTab;
  const content = useRef<HTMLElement>(null);
  const explorer = useRef<HTMLElement>(null);
  const [filter, filterSessions] = useState("");
  const [compact, setCompact] = useState(narrowWorkspace.matches);
  const [explorerOverride, setExplorerOverride] = useState<boolean>();
  const showExplorer = explorerOverride ?? (tab === 0 && !compact);
  useEffect(() => {
    const resize = (event: MediaQueryListEvent) => {
      setCompact(event.matches);
      setExplorerOverride(undefined);
    };
    narrowWorkspace.addEventListener("change", resize);
    return () => narrowWorkspace.removeEventListener("change", resize);
  }, []);
  const [a, left] = useState(""),
    [b, right] = useState(""),
    [diff, result] = useState<Comparison>();
  const [showUnchanged, setShowUnchanged] = useState(false);
  const { projects, sessions, saved } = data;
  const sample = projects.find(
    (snapshot) =>
      snapshot.name === "Parcel desk · sample" && (webDemo || snapshot.url),
  );
  const project = projects.find((p) => p.id === id) || projects[0];
  const sid = project?.id;
  const browserProject = !!sid && isImportedProject(sid);
  const projectId = project?.project;
  const versions = useMemo(
    () => projects.filter((p) => p.project === projectId),
    [projects, projectId],
  );
  const traces = useMemo(() => {
    const snapshots = new Set(versions.map((version) => version.id));
    return sessions.filter((trace) => snapshots.has(trace.snapshot));
  }, [sessions, versions]);
  const matches = traces.filter(
    (t) =>
      tab !== 1 ||
      !filter ||
      [title(t), ...t.spans.map((s) => s.symbol + " " + s.status)]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const t = matches.find((t) => t.id === tid) || matches[0];
  const trace = tab === 1 && t ? assemble(t.spans) : undefined;
  const snap = step?.snapshot || sid;
  const [comparisonSource, setSource] = useState<{ g: Graph; id: string }>();
  const activeGraph = tab === 4 && comparisonSource ? comparisonSource.g : g;
  const replaySpan =
    tab === 0 && playbackSpan?.snapshot === activeGraph?.id
      ? playbackSpan
      : undefined;
  const inspectedSymbol =
    replaySpan?.symbol ??
    (tab === 4 && comparisonSource ? comparisonSource.id : current);
  const file = activeGraph?.nodes.find(
    (n) => n.id === inspectedSymbol && n.ref,
  );
  const sourceRef = file?.ref;
  const sourceNotice =
    file && sourceRef && !replaySpan
      ? `Showing ${file.kind === "file" ? "" : file.label + " in "}${spokenSource(sourceRef)}.`
      : "";
  const traceRefs =
    tab === 1 && g && g.id === t?.snapshot
      ? new Map(g.nodes.map((item) => [item.id, item.ref]))
      : undefined;
  const failure = (e: Error) => warn(e.message);
  const revision = useRef("");
  const refreshOrder = useRef({ requested: 0, applied: 0 });
  async function refresh() {
    const order = refreshOrder.current;
    const number = ++order.requested;
    try {
      const state = await request(
        "state?since=" + encodeURIComponent(revision.current),
      );
      if (number < order.applied) return;
      order.applied = number;
      if (state) {
        revision.current = state.revision;
        update(state);
      }
      down(false);
      setProjectsLoaded(true);
    } catch {
      if (number < order.applied) return;
      order.applied = number;
      down(true);
    }
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 1300);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let live = true;
    graph(undefined);
    if (snap)
      request("graph/" + snap)
        .then((x: Graph) => {
          if (!live) return;
          graph(x);
          select(
            step?.symbol ||
              x.nodes.find((n) => n.kind === "component")?.id ||
              x.nodes[0]?.id ||
              "",
          );
        })
        .catch(failure);
    return () => {
      live = false;
    };
  }, [snap]);
  function navigate(i: number, revealSetup = false) {
    if (i !== tab) setExplorerOverride(undefined);
    setSetupRequested(revealSetup);
    go(i);
    setSource(undefined);
    inspect(undefined);
    warn("");
    search("");
  }
  function focusWorkspace() {
    requestAnimationFrame(() => content.current?.focus());
  }
  function change(p: Snapshot, view = 0, openSource = false) {
    choose(p.id);
    session("");
    left("");
    right("");
    result(undefined);
    filterSessions("");
    navigate(view);
    if (openSource) {
      setExplorerOverride(true);
      requestAnimationFrame(() => explorer.current?.focus());
    } else if (tab === 3 || showHelp || !project) {
      focusWorkspace();
    }
  }
  function pick(n: Item) {
    select(n.id);
    inspect(undefined);
  }
  function show(s: Span) {
    inspect(s);
    select(s.symbol);
  }
  function title(t: Trace) {
    const root = t.spans.find((s) => s.kind === "action");
    return (
      (projects.find((p) => p.id === t.snapshot)?.version || "") +
      " · " +
      (root ? label(root) : "Partial") +
      " · " +
      new Date(t.spans[0].started).toLocaleTimeString() +
      " · " +
      short(t.id)
    );
  }
  async function replayDemo(snapshot: string, showSession = false) {
    try {
      const replayed = await request("replay/" + snapshot, {});
      if (showSession) session(replayed.id);
      await refresh();
    } catch (error) {
      failure(error as Error);
    }
  }
  async function remove(type: string, id: string) {
    if (
      !confirm(
        "Delete saved " +
          type +
          " and related records from Studio? Source files stay on disk.",
      )
    )
      return;
    try {
      await request(type + "/" + id, undefined, "DELETE");
      result(undefined);
      inspect(undefined);
      session("");
      await refresh();
      focusWorkspace();
    } catch (e) {
      failure(e as Error);
    }
  }
  const options = matches.map((t) => (
    <option key={t.id} value={t.id}>
      {title(t)}
    </option>
  ));
  const old = traces.find((t) => t.id === a),
    next = traces.find((t) => t.id === b);
  const savedComparisons = saved.filter((d) =>
    traces.some((t) => t.id === d.a),
  );
  const unchanged =
    diff?.rows.filter((r) => r.state === "unchanged").length ?? 0;
  const projectGroups = new Map<string, Snapshot[]>();
  if (!project || tab === 3)
    for (const snapshot of projects) {
      const group = projectGroups.get(snapshot.project);
      if (group) group.push(snapshot);
      else projectGroups.set(snapshot.project, [snapshot]);
    }
  function report() {
    if (!g) return;
    const lines = [
      "# Architecture · " + project.name,
      "Snapshot " + g.id,
      "Static analysis. Possible requests are inferred. " +
        g.gaps.length +
        " analysis notes.",
      ...g.edges.map(
        (e) =>
          "- " +
          e.from +
          " " +
          e.kind +
          " " +
          e.to +
          " (" +
          e.ref.path +
          ":" +
          e.ref.start +
          ")",
      ),
    ];
    const el = document.createElement("a");
    el.href = URL.createObjectURL(
      new Blob([lines.join("\n")], { type: "text/markdown" }),
    );
    el.download = "architecture.md";
    el.click();
    URL.revokeObjectURL(el.href);
  }
  return (
    <>
      <a className="skip-link" href="#studio-content">
        Skip to workspace
      </a>
      {project && !showHelp && tab !== 3 && (
        <a className="skip-link" href="#source-inspector">
          Skip to source inspector
        </a>
      )}
      <header className="topbar">
        <strong className="brand">
          <span className="brand-mark">
            <ScanLine />
          </span>
          CodeLens <span>Studio</span>
        </strong>
        <nav aria-label="Workspace">
          {tabs.map((s, i) => {
            const Icon = icons[i];
            const selected = !showHelp && i === (project ? tab : 3);
            return (
              <button
                key={s}
                className={selected ? "active" : ""}
                aria-current={selected ? "page" : undefined}
                disabled={!project && i !== 3}
                onClick={() => {
                  navigate(i);
                  focusWorkspace();
                }}
              >
                <Icon />
                {s}
              </button>
            );
          })}
        </nav>
        <div className="topbar-tools">
          <button
            className="help-toggle"
            title="Help and FAQ"
            aria-label="Help"
            aria-current={showHelp ? "page" : undefined}
            onClick={() => {
              navigate(helpTab);
              focusWorkspace();
            }}
          >
            <CircleHelp aria-hidden="true" /> <span>Help</span>
          </button>
          <button
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label={`Switch to ${nextTheme} mode`}
          >
            {nextTheme === "light" ? (
              <Sun aria-hidden="true" />
            ) : (
              <Moon aria-hidden="true" />
            )}
            {nextTheme === "light" ? "Light" : "Dark"}
          </button>
          <span
            className={"connection" + (offline ? " offline" : "")}
            role="status"
          >
            <span className="connection-dot" aria-hidden="true" />
            <span className="connection-label">
              {offline
                ? "Disconnected"
                : webDemo
                  ? "Browser demo"
                  : "Local server"}
            </span>
          </span>
        </div>
      </header>
      {webDemo && (
        <div className="web-demo-banner">
          Open your own project or explore recorded samples.{" "}
          <a href="https://github.com/Mugilan718/CodeLens-Studio/releases/tag/v1.0.0">
            Local setup for full-stack apps
          </a>
          .
        </div>
      )}
      {(offline || notice) && (
        <div role="alert">
          {offline
            ? webDemo
              ? "Could not load demo recordings. Refresh and try again."
              : "Collector unavailable. Start npm run dev and retry."
            : notice}
        </div>
      )}
      {showHelp ? (
        <Help
          contentRef={content}
          webDemo={webDemo}
          trySample={sample ? () => change(sample, 1) : undefined}
          connect={() => {
            navigate(3, true);
            focusWorkspace();
          }}
        />
      ) : !project || tab === 3 ? (
        <main
          id="studio-content"
          ref={content}
          tabIndex={-1}
          className="projects"
        >
          <div className="projects-heading">
            <h1>{webDemo ? "Projects" : "Local projects"}</h1>
          </div>
          {webDemo && (
            <ProjectImport
              onImport={async (imported) => {
                const snapshot = await request("import", imported);
                await refresh();
                change(snapshot, 0, true);
              }}
            />
          )}
          <ProjectSetup
            webDemo={webDemo}
            sample={sample}
            openSample={(snapshot) => change(snapshot, 1)}
            revealGuide={setupRequested}
          />
          <h2 className="project-list-heading">Projects and snapshots</h2>
          {!projectsLoaded && !offline && (
            <p role="status">Loading projects…</p>
          )}
          {projectsLoaded && !project && (
            <p>No snapshots yet. Analyze a local project or start the demo.</p>
          )}
          <div className="project-grid">
            {[...projectGroups].map(([groupId, [latest, ...earlier]]) => (
              <section className="entry" key={groupId}>
                <div className="project-card-heading">
                  <span className="project-icon" aria-hidden="true">
                    <FolderOpen />
                  </span>
                  <div>
                    <h3>{latest.name}</h3>
                    <small>{latest.stack || "JS/TS"}</small>
                  </div>
                  {webDemo && (
                    <button
                      className="project-source"
                      aria-label={`View source for ${latest.name}`}
                      onClick={() => change(latest, 0, true)}
                    >
                      <FileCode2 aria-hidden="true" /> View source
                    </button>
                  )}
                </div>
                <ul
                  className="project-snapshots"
                  aria-label={`Snapshots for ${latest.name}`}
                >
                  {[latest, ...earlier].map((p) => (
                    <li key={p.id}>
                      <button
                        className="project-open"
                        aria-label={`${p.name} · ${p.version}`}
                        onClick={() => change(p)}
                      >
                        <span>{p.version}</span>
                        <ChevronRight aria-hidden="true" />
                      </button>
                      <p>
                        {p.files} files ·{" "}
                        {sessions.some((t) => t.snapshot === p.id)
                          ? webDemo && !isImportedProject(p.id)
                            ? "Sample recordings"
                            : "Traced"
                          : p.url
                            ? "Ready to trace"
                            : "Static only"}
                      </p>
                    </li>
                  ))}
                </ul>
                <details className="project-management">
                  <summary>Manage project</summary>
                  {[latest, ...earlier].map((p) => (
                    <div key={p.id} className="snapshot-management">
                      <p>
                        {p.version} · {new Date(p.time).toLocaleString()}
                        {p.head && ` · Git HEAD ${p.head.slice(0, 10)}`}
                        {p.url && ` · ${p.url}`}
                      </p>
                      <button
                        aria-label={`Delete snapshot ${p.version}`}
                        onClick={() => remove("snapshots", p.id)}
                      >
                        Delete snapshot
                      </button>
                    </div>
                  ))}
                  <button onClick={() => remove("projects", groupId)}>
                    Delete project
                  </button>
                </details>
              </section>
            ))}
          </div>
        </main>
      ) : (
        <Workspace showExplorer={showExplorer}>
          <section
            id="source-explorer"
            className="explorer"
            aria-label="Source explorer"
            ref={explorer}
            tabIndex={-1}
            hidden={!showExplorer}
          >
            <div className="explorer-heading">
              <h2>
                <FolderOpen aria-hidden="true" /> Source explorer
              </h2>
              {g && <small>{Object.keys(g.files).length} files</small>}
            </div>
            <label className="search">
              <Search />
              <input
                aria-label="Find file or symbol"
                placeholder="Find file or symbol"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {g && (
              <>
                <SourceFiles
                  key={g.id}
                  graph={g}
                  selected={current}
                  query={q}
                  onSelect={(item) => {
                    if (step && step.snapshot !== sid) choose(step.snapshot);
                    pick(item);
                    go(0);
                  }}
                />
                <details className="explorer-tools">
                  <summary>Analysis &amp; export</summary>
                  <small className="snapshot-id">Snapshot {short(g.id)}</small>
                  <details>
                    <summary>{g.gaps.length} analysis notes</summary>
                    {g.gaps.map((s) => (
                      <p key={s}>{s}</p>
                    ))}
                  </details>
                  <button className="export-guide" onClick={report}>
                    <Download aria-hidden="true" /> Markdown guide
                  </button>
                </details>
              </>
            )}
          </section>
          <section
            className="workspace-content"
            id="studio-content"
            aria-labelledby="workspace-heading"
            ref={content}
            tabIndex={-1}
          >
            <div className="heading">
              <div className="heading-title">
                <h1 id="workspace-heading">
                  {tabs[tab] === "Architecture"
                    ? "Architecture map"
                    : tabs[tab]}
                </h1>
                <small className="view-count">
                  {tab === 0
                    ? g &&
                      g.nodes.length + " nodes · " + g.edges.length + " links"
                    : tab === 4
                      ? versions.length + " snapshots"
                      : traces.length + " sessions"}
                </small>
              </div>
              <div className="heading-tools">
                <button
                  type="button"
                  className="files-toggle"
                  aria-expanded={showExplorer}
                  aria-controls="source-explorer"
                  onClick={() => setExplorerOverride(!showExplorer)}
                >
                  <PanelLeft aria-hidden="true" /> Files
                </button>
                <select
                  className="snapshot-switcher"
                  aria-label="Project snapshot"
                  value={sid}
                  onChange={(e) =>
                    change(
                      projects.find((p) => p.id === e.target.value)!,
                      tab,
                    )
                  }
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} / {p.version}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {tab === 0 && g && (
              <Canvas
                key={g.id}
                g={g}
                current={current}
                pick={pick}
                onPlaybackStep={followPlayback}
                traces={traces.filter((t) => t.snapshot === g.id)}
                sessionTitle={title}
              />
            )}
            {tab === 4 && (
              <Changes
                key={project.project}
                versions={versions}
                traces={traces}
                selected={comparisonSource}
                load={request}
                replay={webDemo ? replayDemo : undefined}
                open={(g, id) => setSource({ g, id })}
                openCompare={(baseline, candidate) => {
                  navigate(2);
                  left(baseline);
                  right(candidate);
                  result(undefined);
                  focusWorkspace();
                }}
              />
            )}
            {tab === 1 && (
              <section className="scroll work-view">
                {browserProject ? (
                  <BrowserPreview
                    key={sid}
                    snapshot={project.id}
                    onSpans={(spans) => {
                      void request("preview-spans/" + sid, spans)
                        .then(refresh)
                        .catch(failure);
                    }}
                  />
                ) : (
                  <section
                    className="work-card trace-capture"
                    aria-labelledby="capture-heading"
                  >
                    <div className="section-heading">
                      <h2 id="capture-heading">
                        {webDemo ? "Sample recordings" : "Capture"}
                      </h2>
                      <p
                        className={
                          "record-status" +
                          (project.recording && project.url ? " recording" : "")
                        }
                        role="status"
                      >
                        {webDemo &&
                        traces.some((trace) => trace.snapshot === sid)
                          ? "Recorded sample"
                          : project.url
                            ? project.recording
                              ? "Listening for instrumented actions"
                              : "Recording paused"
                            : "Static snapshot"}
                      </p>
                    </div>
                    <div className="bar trace-actions">
                      {versions
                        .filter((p) => p.url)
                        .map((p) => (
                          <a
                            key={p.id}
                            href={p.url}
                            target="_blank"
                            rel="noreferrer"
                            title={p.url}
                          >
                            Open {p.version} <ExternalLink />
                          </a>
                        ))}
                      {webDemo ? (
                        traces.some(
                          (trace) => trace.snapshot === project.id,
                        ) && (
                          <button
                            onClick={() => void replayDemo(project.id, true)}
                          >
                            Replay {project.version} recording
                          </button>
                        )
                      ) : project.url ? (
                        <button
                          className="record-button"
                          onClick={() =>
                            request("record/" + sid, {
                              enabled: !project.recording,
                            })
                              .then(refresh)
                              .catch(failure)
                          }
                        >
                          {project.recording
                            ? "■ Stop recording"
                            : "● Start recording"}{" "}
                          {project.version}
                        </button>
                      ) : (
                        <p>Static only. Configure an origin and SDK first.</p>
                      )}
                    </div>
                  </section>
                )}
                {traces.length > 0 && (
                  <section
                    className="work-card trace-sessions"
                    aria-labelledby="sessions-heading"
                  >
                    <div className="section-heading">
                      <h2 id="sessions-heading">Recorded sessions</h2>
                    </div>
                    <label className="search">
                      <Search />
                      <input
                        aria-label="Filter sessions"
                        placeholder="Filter session list by action, symbol or status"
                        value={filter}
                        onChange={(e) => {
                          filterSessions(e.target.value);
                          session("");
                          inspect(undefined);
                        }}
                      />
                      <small role="status">{options.length} matches</small>
                    </label>
                    {t ? (
                      <div className="bar session-tools">
                        <select
                          aria-label="Session"
                          value={t.id}
                          onChange={(e) => {
                            session(e.target.value);
                            inspect(undefined);
                          }}
                        >
                          {options}
                        </select>
                        <button
                          onClick={() => {
                            session("");
                            inspect(undefined);
                          }}
                        >
                          Latest
                        </button>
                        <button
                          aria-label="Delete trace"
                          onClick={() => remove("traces", t.id)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ) : (
                      <p>
                        No matching sessions. Clear the search to see all
                        traces.
                      </p>
                    )}
                  </section>
                )}
                {!traces.length && (
                  <div className="empty">
                    <Activity aria-hidden="true" />
                    <h2>
                      {webDemo && !browserProject
                        ? "No sample recordings"
                        : "No traces yet"}
                    </h2>
                    {browserProject
                      ? "Interact with the preview to record an action."
                      : webDemo
                        ? "Choose a recorded sample in Projects."
                        : "Open the connected app and perform an instrumented action."}
                  </div>
                )}
                {t && trace && (
                  <section
                    className="work-card trace-execution"
                    aria-labelledby="execution-heading"
                  >
                    <div className="section-heading">
                      <div>
                        <h2 id="execution-heading">Execution timeline</h2>
                        <small>{trace.rows.length} spans</small>
                      </div>
                      <button
                        onClick={() => {
                          const lines = [
                            "# Recorded interaction",
                            "Coverage: " +
                              (trace.partial
                                ? "partial"
                                : "linked SDK spans only"),
                            "Names, absolute times, outputs and IDs omitted.",
                            ...trace.rows.map(
                              ({ depth, s }) =>
                                "  ".repeat(depth) +
                                "- " +
                                s.kind +
                                " · " +
                                s.status +
                                (s.http ? " · HTTP " + s.http : "") +
                                " · " +
                                s.ms.toFixed(1) +
                                " ms",
                            ),
                          ];
                          const link = document.createElement("a");
                          link.download = "interaction.md";
                          link.href = URL.createObjectURL(
                            new Blob([lines.join("\n")], {
                              type: "text/markdown",
                            }),
                          );
                          link.click();
                          URL.revokeObjectURL(link.href);
                        }}
                      >
                        <Download />
                        Anonymous trace
                      </button>
                    </div>
                    {trace.partial && (
                      <p className="warning">
                        Partial trace · missing parent or server correlation
                      </p>
                    )}
                    <div
                      className="timeline"
                      role="group"
                      aria-label="Recorded spans"
                    >
                      {trace.rows.map(({ s, depth }) => {
                        const spanRef = traceRefs?.get(s.symbol);
                        return (
                          <button
                            key={s.id}
                            className={
                              "row " + (s.id === step?.id ? "active" : "")
                            }
                            data-status={s.status}
                            aria-pressed={s.id === step?.id}
                            onClick={() => {
                              session(t.id);
                              show(s);
                            }}
                            style={
                              {
                                "--trace-depth": Math.min(depth, 8),
                              } as React.CSSProperties
                            }
                          >
                            <span>
                              {depth > 0 && <span aria-hidden="true">└ </span>}
                              {label(s)}
                              <small>{s.kind}</small>
                            </span>
                            <em className={s.status}>{value(s)}</em>
                            {spanRef && (
                              <span className="sr-only">
                                Source {spokenSource(spanRef)}.
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <details className="trace-details">
                      <summary>Trace details</summary>
                      <p className="trace-id">Trace {t.id}</p>
                      <p>
                        Completed SDK spans. Uninstrumented work and dropped
                        events may be missing.
                      </p>
                    </details>
                  </section>
                )}
              </section>
            )}
            {tab === 2 && (
              <section className="scroll work-view">
                <section className="work-card" aria-labelledby="compare-setup">
                  <div className="section-heading">
                    <h2 id="compare-setup">Choose recordings</h2>
                  </div>
                  <div className="pair compare-pickers">
                    {["Baseline", "Candidate"].map((s, i) => (
                      <label key={s}>
                        {s}
                        <select
                          aria-label={s}
                          value={i ? b : a}
                          onChange={(e) => {
                            (i ? right : left)(e.target.value);
                            result(undefined);
                          }}
                        >
                          <option value="">Choose session</option>
                          {options}
                        </select>
                        {(i ? next : old) && (
                          <small>
                            {short((i ? next : old)!.snapshot)} ·{" "}
                            {assemble((i ? next : old)!.spans).partial
                              ? "Partial"
                              : "Linked"}{" "}
                            · SDK only
                          </small>
                        )}
                      </label>
                    ))}
                  </div>
                  <div className="compare-actions">
                    <button
                      className="primary"
                      disabled={!a || !b || a === b}
                      onClick={() =>
                        request("compare", { a, b }).then(result).catch(failure)
                      }
                    >
                      Compare sessions
                    </button>
                    <p>
                      {traces.length < 2
                        ? "Record two sessions of the same action first."
                        : "Use the same action, inputs and environment."}
                    </p>
                  </div>
                  {old &&
                    next &&
                    old.spans.find((s) => s.kind === "action")?.symbol !==
                      next.spans.find((s) => s.kind === "action")?.symbol && (
                      <p className="warning">Different actions selected</p>
                    )}
                </section>
                {diff && (
                  <section
                    className="work-card diff-results"
                    aria-labelledby="compare-results"
                  >
                    <div className="section-heading">
                      <div>
                        <h2 id="compare-results">Observed changes</h2>
                        <small role="status">
                          {diff.rows.length - unchanged} changed · {unchanged}{" "}
                          unchanged
                        </small>
                      </div>
                      {unchanged > 0 && (
                        <label className="show-unchanged">
                          <input
                            type="checkbox"
                            checked={showUnchanged}
                            onChange={(e) => setShowUnchanged(e.target.checked)}
                          />{" "}
                          Show unchanged
                        </label>
                      )}
                    </div>
                    {diff.rows.length === unchanged && !showUnchanged && (
                      <p className="panel-message">
                        No differences in captured steps or outputs.
                      </p>
                    )}
                    {(diff.rows.length !== unchanged || showUnchanged) && (
                      <div className="diff-columns" aria-hidden="true">
                        <span>Baseline</span>
                        <span>Candidate</span>
                      </div>
                    )}
                    <div className="diff-list">
                      {diff.rows.map(
                        ({ left, right, state }, i) =>
                          (showUnchanged || state !== "unchanged") && (
                            <div key={i} className={"diff " + state}>
                              <small>{state}</small>
                              <div className="pair">
                                {[left, right].map((s, j) =>
                                  s ? (
                                    <button
                                      key={j}
                                      aria-pressed={step?.id === s.id}
                                      onClick={() => show(s)}
                                    >
                                      {label(s)}
                                      <small>
                                        {s.kind} · {value(s)}
                                      </small>
                                      <small>{s.symbol.split("#")[0]}</small>
                                    </button>
                                  ) : (
                                    <span key={j}>—</span>
                                  ),
                                )}
                              </div>
                            </div>
                          ),
                      )}
                    </div>
                    <details className="trace-details">
                      <summary>About comparison coverage</summary>
                      <p>
                        Missing steps may reflect instrumentation coverage or
                        renames. Measured timings are observational, and trace
                        differences alone cannot establish the cause of a
                        change.
                      </p>
                    </details>
                  </section>
                )}
                {savedComparisons.length > 0 && (
                  <details className="work-card saved-comparisons">
                    <summary>
                      Saved comparisons <small>{savedComparisons.length}</small>
                    </summary>
                    {savedComparisons.map((d) => (
                      <div key={d.id} className="bar">
                        <button
                          onClick={() =>
                            request("compare/" + d.id)
                              .then((x) => {
                                left(x.a);
                                right(x.b);
                                result(x);
                              })
                              .catch(failure)
                          }
                        >
                          {short(d.a)} → {short(d.b)}
                        </button>
                        <button
                          aria-label="Delete comparison"
                          onClick={() => remove("comparisons", d.id)}
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                  </details>
                )}
              </section>
            )}
          </section>
          <section
            id="source-inspector"
            className="inspector"
            aria-label="Source inspector"
            aria-describedby={sourceRef ? "inspector-location" : undefined}
            tabIndex={-1}
          >
            <p
              className="sr-only"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {sourceNotice}
            </p>
            {file && activeGraph ? (
              <Inspector
                modelUrl={data.modelUrl}
                g={activeGraph}
                n={file}
                s={replaySpan ?? step}
                followingPlayback={!!replaySpan}
                pick={(n) => {
                  if (tab === 4) {
                    setSource({ g: activeGraph, id: n.id });
                    return;
                  }
                  if (step) choose(step.snapshot);
                  pick(n);
                }}
              />
            ) : (
              <p>
                {replaySpan
                  ? "Source is unavailable for this recorded step."
                  : "Loading source…"}
              </p>
            )}
          </section>
        </Workspace>
      )}
    </>
  );
}
function Inspector({
  modelUrl,
  g,
  n,
  s,
  followingPlayback,
  pick,
}: {
  g: Graph;
  n: Item;
  s?: Span;
  followingPlayback: boolean;
  modelUrl?: string;
  pick: (n: Item) => void;
}) {
  const ref = n.ref!,
    source = g.files[ref.path],
    code = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (code.current) {
      code.current.scrollTop = Math.max(0, (ref.start - 4) * 21);
      code.current.scrollLeft = 0;
    }
  }, [ref.path, ref.start, s?.id]);
  const edges = g.edges.filter((e) => e.from === n.id || e.to === n.id);
  const paths = new Map([[n.id, [n.id]]]);
  const reverse = new Map<string, typeof edges>();
  for (const e of g.edges) {
    if (!reverse.has(e.to)) reverse.set(e.to, []);
    reverse.get(e.to)!.push(e);
  }
  for (const [id, path] of paths)
    for (const e of reverse.get(id) || []) {
      if (paths.size <= 500 && path.length < 32 && !paths.has(e.from))
        paths.set(e.from, [
          e.from,
          ...(e.inferred ? ["(inferred)"] : []),
          ...path,
        ]);
    }
  return (
    <>
      <div className="inspector-heading">
        <p className="eyebrow inspector-label">
          <Code2 aria-hidden="true" /> Source inspector
        </p>
        <h2>{n.label}</h2>
        <small className="source-location" id="inspector-location">
          {ref.path}:{ref.start}–{ref.end}
        </small>
      </div>
      <div
        className="source-panel"
        data-trace-status={s?.status}
        data-playback-status={followingPlayback ? s?.status : undefined}
      >
        <div className="source-tab">
          <FileCode2 aria-hidden="true" />
          <span>{ref.path.split("/").at(-1)}</span>
          <small>
            {followingPlayback
              ? s?.status === "error"
                ? "Playback · Failed"
                : s?.status === "incomplete"
                  ? "Playback · Incomplete"
                  : "Following playback"
              : "Read only"}
          </small>
        </div>
        <div
          className="source-scroll"
          ref={code}
          role="region"
          aria-label={`Source code for ${ref.path}`}
          tabIndex={0}
        >
          <code>
            {source.split("\n").map((line, i) => (
              <span
                key={i}
                className={
                  i + 1 >= ref.start && i + 1 <= ref.end
                    ? "source-line highlight"
                    : "source-line"
                }
              >
                <i aria-hidden="true">{i + 1}</i>
                <span
                  dangerouslySetInnerHTML={{
                    __html: hljs.highlight(line, { language: "ts" }).value,
                  }}
                />
              </span>
            ))}
          </code>
        </div>
        <SourceCopy key={g.id + ":" + n.id} graph={g} item={n} />
      </div>
      <div className="note inspector-note">
        {s ? (
          <>
            <em>Observed · {s.kind}</em>
            <p>
              {s.kind === "action"
                ? n.kind === "react-effect"
                  ? "React invoked this effect lifecycle callback."
                  : n.kind === "render-callback"
                    ? "This render callback ran. React may render without committing the result."
                    : "This handler started the interaction."
                : s.kind === "http-server"
                  ? "Express received the matching request."
                  : s.kind === "http-client"
                    ? "This function sent an instrumented request."
                    : "This function ran inside its parent span."}{" "}
              {value(s)}
            </p>
            <small>
              Span {short(s.id)} {s.parent && "← " + short(s.parent)}
            </small>
          </>
        ) : (
          <>
            <b>Static · {n.kind}</b>
            <p>
              {n.kind === "route"
                ? "Express registers this HTTP handler here."
                : n.kind === "component"
                  ? "This component defines part of the interface."
                  : "Source definition in " + ref.path + "."}{" "}
              {edges.length} direct links.
            </p>
          </>
        )}
      </div>
      {modelUrl && (
        <LocalGuide
          key={g.id + n.id}
          url={modelUrl}
          run={() =>
            request("guide", { snapshot: g.id, symbol: n.id, consent: true })
          }
        />
      )}
      {edges.length > 0 && (
        <details className="inspector-fold">
          <summary>
            Evidence <small>{edges.length} links</small>
          </summary>
          {edges.map((e, i) => {
            const other = g.nodes.find(
              (x) => x.id === (e.from === n.id ? e.to : e.from),
            )!;
            return (
              <button
                key={i}
                disabled={!other.ref}
                className="link"
                onClick={() => pick(other)}
              >
                {e.from === n.id ? "→" : "←"} {e.inferred ? "Inferred · " : ""}
                {e.kind} · {other.label} ({e.ref.path}:{e.ref.start})
              </button>
            );
          })}
        </details>
      )}
      {paths.size > 1 && (
        <details className="inspector-fold">
          <summary>Potential impact · {paths.size - 1}</summary>
          {[...paths.values()].slice(1).map((p) => (
            <p key={p[0]}>{p.join(" → ")}</p>
          ))}
        </details>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
