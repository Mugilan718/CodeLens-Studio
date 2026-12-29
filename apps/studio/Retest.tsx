import { useMemo, useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import type { changes } from "../../packages/core/changes";
import type { Graph, Snapshot, Trace } from "../../packages/core/model";
import { retest } from "../../packages/core/retest";
import { retestReport } from "./retestReport";
import { recordedValue, spanLabel } from "./traceFormat";

const evidenceLabels = {
  observed: "Changed symbol recorded",
  dependency: "Possible dependency",
  file: "Same file as a change",
};

type CompletedReview = Exclude<
  ReturnType<typeof retest>[number]["review"],
  { status: "pending" }
>;

function ReviewDetails({ review }: { review: CompletedReview }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="trace-details"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Review recorded steps</summary>
      {expanded && review.changed.length > 0 && (
        <>
          <h5>Changed steps</h5>
          <ul>
            {review.changed.map(({ left, right, state }) => {
              const span = (right ?? left)!;
              return (
                <li key={span.id}>
                  <strong>
                    {spanLabel(span)} · {state}
                  </strong>
                  <small>
                    {left && right
                      ? `${recordedValue(left)} → ${recordedValue(right)}`
                      : recordedValue(span)}
                  </small>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {expanded && review.unchanged.length > 0 && (
        <>
          <h5>Matching steps</h5>
          <ul>
            {review.unchanged.map(({ right }) => (
              <li key={right!.id}>
                {spanLabel(right!)} <small>{recordedValue(right!)}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export function Retest({
  before,
  after,
  rows,
  traces,
  earlier,
  later,
  open,
  openCompare,
}: {
  before: Graph;
  after: Graph;
  rows: ReturnType<typeof changes>;
  traces: Trace[];
  earlier: Snapshot;
  later: Snapshot;
  open: (graph: Graph, id: string) => void;
  openCompare: (baseline: string, candidate: string) => void;
}) {
  const actions = useMemo(
    () => retest(before, after, rows, traces),
    [before, after, rows, traces],
  );
  const changed = actions.filter(({ review }) => review.status === "changed");
  const unchanged = actions.filter(
    ({ review }) => review.status === "unchanged",
  );
  const pending = actions.filter(({ review }) => review.status === "pending");
  const linked = actions.filter(({ evidence }) => evidence).length;
  const withoutEvidence = actions.length - linked;
  const firstPage = 5;

  function actionName({ id, evidence }: (typeof actions)[number]) {
    const graph = evidence?.snapshot === before.id ? before : after;
    return (
      graph.nodes.find((item) => item.id === id)?.label ??
      before.nodes.find((item) => item.id === id)?.label ??
      id.split("#").at(-1) ??
      id
    );
  }

  function download() {
    const report = retestReport(
      earlier,
      later,
      { changed, unchanged, pending },
      actionName,
    );
    const url = URL.createObjectURL(
      new Blob([report], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "codelens-retest-report.md";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function actionRow(action: (typeof actions)[number]) {
    const { id, baseline, candidate, evidence, review } = action;
    const fromEarlier = evidence?.snapshot === before.id;
    const version = fromEarlier ? earlier.version : later.version;
    const graph = fromEarlier ? before : after;
    const label = actionName(action);
    return (
      <li className="retest-row" key={id}>
        <div className="retest-action">
          <h4>{label}</h4>
          {evidence ? (
            <>
              <small className="retest-evidence" data-kind={evidence.kind}>
                {evidenceLabels[evidence.kind]} · {version}
              </small>
              <button
                type="button"
                className="retest-source"
                onClick={() => open(graph, evidence.target.id)}
              >
                {evidence.target.kind !== "file" && (
                  <strong>{evidence.target.label}</strong>
                )}
                <span>
                  {evidence.target.ref!.path}:{evidence.target.ref!.start}
                </span>
              </button>
              {evidence.path.length > 0 && (
                <details className="trace-details">
                  <summary>Show dependency path</summary>
                  <ol>
                    {evidence.path.map((edge) => (
                      <li key={edge.from}>
                        {edge.from} → {edge.to} · {edge.kind}
                        {edge.inferred && " · inferred"}
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </>
          ) : (
            <small>No linked source change</small>
          )}
        </div>
        {baseline && candidate && (
          <button
            onClick={() => openCompare(baseline.trace.id, candidate.trace.id)}
          >
            Open in Compare
          </button>
        )}
        <div className="retest-result" data-status={review.status}>
          {candidate && (
            <time
              className="retest-run"
              dateTime={new Date(candidate.started).toISOString()}
            >
              Latest run · {new Date(candidate.started).toLocaleTimeString()}
            </time>
          )}
          {review.status === "pending" ? (
            <small>{review.reason}</small>
          ) : (
            <>
              <strong>
                {review.status === "changed" ? "Changed" : "Unchanged"}
              </strong>
              <small>
                {review.changed.length} changed · {review.unchanged.length}{" "}
                matching steps
              </small>
              <ReviewDetails review={review} />
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <section className="work-card retest-panel" aria-labelledby="retest-title">
      <div className="section-heading">
        <div>
          <h2 id="retest-title">What should I retest?</h2>
          {linked > 0 && (
            <small>
              {linked} {linked === 1 ? "action" : "actions"} linked to changes
            </small>
          )}
        </div>
        <div className="retest-tools">
          {later.url && (
            <a href={later.url} target="_blank" rel="noreferrer">
              Open {later.version} to retest <ExternalLink aria-hidden="true" />
            </a>
          )}
          <button type="button" onClick={download}>
            <Download aria-hidden="true" /> Download retest report
          </button>
        </div>
      </div>
      {later.url && !later.recording && (
        <p className="warning">
          Start recording in Live trace before retesting {later.version}.
        </p>
      )}
      {rows.length === 0 && (
        <p>No changed source text found in these snapshots.</p>
      )}
      {actions.length === 0 ? (
        <p>Record an action in Live trace to start the checklist.</p>
      ) : (
        <>
          <p className="retest-summary" role="status">
            <span>
              <strong>{changed.length}</strong> changed
            </span>
            <span>
              <strong>{unchanged.length}</strong> unchanged
            </span>
            <span>
              <strong>{pending.length}</strong> still needs testing
            </span>
          </p>
          {[
            { heading: "Retested actions", items: [...changed, ...unchanged] },
            { heading: "Still needs testing", items: pending },
          ]
            .filter(({ items }) => items.length > 0)
            .map(({ heading, items }) => (
              <div className="retest-group" key={heading}>
                <h3>{heading}</h3>
                <ul className="retest-list">
                  {items.slice(0, firstPage).map(actionRow)}
                </ul>
                {items.length > firstPage && (
                  <details className="trace-details">
                    <summary>Show {items.length - firstPage} more</summary>
                    <ul className="retest-list">
                      {items.slice(firstPage).map(actionRow)}
                    </ul>
                  </details>
                )}
              </div>
            ))}
        </>
      )}
      {actions.length > 0 && (
        <p className="retest-coverage">
          {withoutEvidence > 0 &&
            `${withoutEvidence} recorded ${withoutEvidence === 1 ? "action has" : "actions have"} no linked change evidence. `}
          Results cover recorded steps, statuses and captured outputs.
          Unrecorded actions still need checking.
        </p>
      )}
    </section>
  );
}
