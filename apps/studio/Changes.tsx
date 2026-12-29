import React, { useState, useEffect, useMemo } from "react";
import type { Graph, Snapshot, Trace } from "../../packages/core/model";
import { changes } from "../../packages/core/changes";
import { Retest } from "./Retest";
export function Changes({
  versions,
  traces,
  selected,
  load,
  open,
  openCompare,
  replay,
}: {
  versions: Snapshot[];
  traces: Trace[];
  selected?: { g: Graph; id: string };
  load: (path: string) => Promise<Graph>;
  open: (g: Graph, id: string) => void;
  openCompare: (baseline: string, candidate: string) => void;
  replay?: (snapshot: string) => void;
}) {
  const [olderChoice, setOlder] = useState(versions[1]?.id || ""),
    [newerChoice, setNewer] = useState(versions[0]?.id || "");
  const earlier = versions.find((v) => v.id === olderChoice) ?? versions[1];
  const later = versions.find((v) => v.id === newerChoice) ?? versions[0];
  const older = earlier?.id;
  const newer = later?.id;
  const [loaded, setPair] = useState<Graph[]>(),
    [error, fail] = useState(false),
    [filter, search] = useState("");
  const pair =
    loaded?.[0].id === older && loaded?.[1].id === newer ? loaded : undefined;
  useEffect(() => {
    let live = true;
    setPair(undefined);
    fail(false);
    if (older && newer && older !== newer)
      Promise.all([older, newer].map((id) => load("graph/" + id)))
        .then((data) => {
          if (live) setPair(data);
        })
        .catch(() => {
          if (live) fail(true);
        });
    return () => {
      live = false;
    };
  }, [older, newer, load]);
  const rows = useMemo(() => (pair ? changes(pair[0], pair[1]) : []), [pair]);
  if (versions.length < 2)
    return (
      <section className="scroll work-view">
        <div className="empty">
          <h2>One snapshot available</h2>
          <p>
            Run the analyze command again after editing a source file. The next
            snapshot will appear here.
          </p>
        </div>
      </section>
    );
  return (
    <section className="scroll work-view">
      <section className="work-card" aria-labelledby="change-pickers">
        <div className="section-heading">
          <h2 id="change-pickers">Choose snapshots</h2>
        </div>
        <div className="pair compare-pickers">
          {["Earlier source", "Later source"].map((title, i) => (
            <label key={title}>
              {title}
              <select
                aria-label={title}
                value={i ? newer : older}
                onChange={(e) => (i ? setNewer : setOlder)(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version} · {v.id.slice(-7)}{" "}
                    {v.head && " · HEAD " + v.head.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {replay &&
          newer &&
          traces.some((trace) => trace.snapshot === newer) && (
            <button onClick={() => replay(newer)}>
              Replay candidate recording
            </button>
          )}
        <details className="trace-details">
          <summary>Snapshot coverage</summary>
          <p>
            Snapshots contain redacted working files and can include uncommitted
            edits. Git HEAD identifies the checkout at analysis time.
          </p>
        </details>
      </section>
      {error ? (
        <p className="warning">Snapshot unavailable. Choose another pair.</p>
      ) : older === newer ? (
        <p>Choose two different snapshots.</p>
      ) : !pair || !earlier || !later ? (
        <p>Reading source…</p>
      ) : (
        <>
          <Retest
            before={pair[0]}
            after={pair[1]}
            rows={rows}
            traces={traces}
            earlier={earlier}
            later={later}
            open={open}
            openCompare={openCompare}
          />
          <section
            className="work-card diff-results"
            aria-labelledby="change-list"
          >
            <div className="section-heading">
              <div>
                <h2 id="change-list">Changed source</h2>
                <small>
                  {
                    rows.filter(
                      (r) =>
                        r.before?.kind === "file" || r.after?.kind === "file",
                    ).length
                  }{" "}
                  changed files · {rows.length} entries
                </small>
              </div>
              <label className="search">
                <input
                  aria-label="Filter changes"
                  placeholder="Filter changed symbols or files"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            </div>
            <div className="diff-columns" aria-hidden="true">
              <span>Earlier</span>
              <span>Later</span>
            </div>
            <div className="diff-list">
              {rows
                .filter((r) =>
                  r.id.toLowerCase().includes(filter.toLowerCase()),
                )
                .map((row) => (
                  <div key={row.id} className={"diff " + row.state}>
                    <small>{row.state}</small>
                    <div className="pair">
                      {[row.before, row.after].map((n, i) =>
                        n ? (
                          <button
                            key={i}
                            aria-pressed={
                              selected?.g.id === pair[i].id &&
                              selected.id === row.id
                            }
                            onClick={() => open(pair[i], row.id)}
                          >
                            {n.label}
                            <small>
                              {n.ref?.path}:{n.ref?.start} · {n.kind}
                            </small>
                          </button>
                        ) : (
                          <span key={i}>—</span>
                        ),
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </section>
        </>
      )}
    </section>
  );
}
