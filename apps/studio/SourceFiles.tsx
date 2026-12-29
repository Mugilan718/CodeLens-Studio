import React, { useEffect, useMemo, useState } from "react";
import { ChevronRight, FileCode2, PanelRightOpen } from "lucide-react";
import type { Graph, Item } from "../../packages/core/model";

export function SourceFiles({
  graph,
  selected,
  query,
  onSelect,
}: {
  graph: Graph;
  selected: string;
  query: string;
  onSelect: (item: Item) => void;
}) {
  const activePath = graph.nodes.find((item) => item.id === selected)?.ref
    ?.path;
  const [expanded, setExpanded] = useState(
    () => new Set(activePath ? [activePath] : []),
  );
  const [searchClosed, setSearchClosed] = useState<{
    query: string;
    paths: Set<string>;
  }>();

  useEffect(() => {
    if (activePath) {
      setExpanded((previous) =>
        previous.has(activePath)
          ? previous
          : new Set([...previous, activePath]),
      );
    }
  }, [activePath]);

  const files = useMemo(() => {
    const groups = new Map<string, { file: Item; symbols: Item[] }>();
    for (const item of graph.nodes) {
      if (item.kind === "file" && item.ref) {
        groups.set(item.ref.path, { file: item, symbols: [] });
      }
    }
    for (const item of graph.nodes) {
      if (item.kind !== "file" && item.ref) {
        groups.get(item.ref.path)?.symbols.push(item);
      }
    }
    for (const group of groups.values()) {
      group.symbols.sort(
        (a, b) => a.ref!.start - b.ref!.start || a.ref!.column - b.ref!.column,
      );
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }, [graph]);

  const term = query.trim().toLowerCase();
  const matching = files.flatMap(([path, group]) => {
    if (!term || path.toLowerCase().includes(term)) return [{ path, ...group }];
    const symbols = group.symbols.filter(
      (item) =>
        item.id.toLowerCase().includes(term) ||
        item.label.toLowerCase().includes(term),
    );
    return symbols.length ? [{ path, file: group.file, symbols }] : [];
  });

  function toggle(path: string) {
    if (term) {
      setSearchClosed((previous) => {
        const paths = new Set(previous?.query === term ? previous.paths : []);
        if (paths.has(path)) paths.delete(path);
        else paths.add(path);
        return { query: term, paths };
      });
      return;
    }
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function symbol(item: Item) {
    return (
      <li key={item.id}>
        <button
          className={"tree" + (selected === item.id ? " active" : "")}
          title={item.id}
          aria-pressed={selected === item.id}
          onClick={() => onSelect(item)}
        >
          <span className="symbol-name">{item.label}</span>
          <span className="symbol-line">L{item.ref!.start}</span>
        </button>
      </li>
    );
  }

  if (!matching.length)
    return (
      <p className="source-empty">
        {term ? "No matching files or symbols." : "No source files."}
      </p>
    );

  return (
    <ul className="source-files" aria-label="Source files">
      {matching.map(({ path, file, symbols }) => {
        const open = term
          ? searchClosed?.query !== term || !searchClosed.paths.has(path)
          : expanded.has(path);
        const callbacks = term
          ? []
          : symbols.filter((item) => item.label === "callback");
        const primary = term
          ? symbols
          : symbols.filter((item) => item.label !== "callback");
        return (
          <li className="source-file" key={path}>
            <div
              className={
                "file-row" + (activePath === path ? " current-file" : "")
              }
            >
              <button
                className="file-disclosure"
                aria-expanded={open}
                onClick={() => toggle(path)}
              >
                <ChevronRight className="file-chevron" aria-hidden="true" />
                <FileCode2 aria-hidden="true" />
                <span className="file-path" title={path}>
                  {path}
                </span>
                <span className="symbol-count">
                  {symbols.length}
                  <span className="sr-only">
                    {" "}
                    {symbols.length === 1 ? "symbol" : "symbols"}
                  </span>
                </span>
              </button>
              <button
                className="file-open"
                aria-label={`Open source for ${path}`}
                title="Open file in Inspector"
                aria-pressed={selected === file.id}
                onClick={() => onSelect(file)}
              >
                <PanelRightOpen aria-hidden="true" />
              </button>
            </div>
            {open &&
              (symbols.length ? (
                <ul className="file-symbols" aria-label={`Symbols in ${path}`}>
                  {primary.map(symbol)}
                  {callbacks.length > 0 && (
                    <li>
                      <details
                        className="callback-group"
                        open={
                          callbacks.some((item) => item.id === selected) ||
                          undefined
                        }
                      >
                        <summary>
                          {callbacks.length} anonymous{" "}
                          {callbacks.length === 1 ? "callback" : "callbacks"}
                        </summary>
                        <ul
                          className="file-symbols"
                          aria-label={`Anonymous callbacks in ${path}`}
                        >
                          {callbacks.map(symbol)}
                        </ul>
                      </details>
                    </li>
                  )}
                </ul>
              ) : (
                <p className="source-empty">No symbols found.</p>
              ))}
          </li>
        );
      })}
    </ul>
  );
}
