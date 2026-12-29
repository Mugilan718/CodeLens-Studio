import React, { useState } from "react";
import { Copy, Files } from "lucide-react";
import type { Graph, Item, Ref } from "../../packages/core/model";

function sourceRange(source: string, ref: Ref) {
  const lines = source.split("\n");
  if (ref.start === ref.end)
    return lines[ref.start - 1].slice(ref.column, ref.endColumn);
  return [
    lines[ref.start - 1].slice(ref.column),
    ...lines.slice(ref.start, ref.end - 1),
    lines[ref.end - 1].slice(0, ref.endColumn),
  ].join("\n");
}

export function SourceCopy({ graph, item }: { graph: Graph; item: Item }) {
  const [message, setMessage] = useState("");
  const ref = item.ref!;
  const source = graph.files[ref.path];
  const exact = graph.sourceColumnsPreserved || !source.includes("[redacted]");
  const selection =
    item.kind === "file"
      ? "Copy file"
      : item.method
        ? "Copy method"
        : item.kind === "function"
          ? "Copy function"
          : "Copy selected";
  async function copy(text: string, confirmation: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(confirmation);
    } catch {
      setMessage(
        "Clipboard unavailable. Select the source text to copy it manually.",
      );
    }
  }
  return (
    <div className="source-copy">
      <div className="copy-actions">
        <button
          disabled={item.kind !== "file" && !exact}
          onClick={() =>
            copy(
              item.kind === "file" ? source : sourceRange(source, ref),
              "Copied " + item.label,
            )
          }
        >
          <Copy aria-hidden="true" />
          {selection}
        </button>
        {item.classRef && exact && (
          <button
            onClick={() =>
              copy(sourceRange(source, item.classRef!), "Copied whole class")
            }
          >
            <Files aria-hidden="true" />
            Copy class
          </button>
        )}
        {item.kind !== "file" && (
          <button onClick={() => copy(source, "Copied file")}>Copy file</button>
        )}
      </div>
      <p role="status">
        {message ||
          (!exact && item.kind !== "file"
            ? "Reanalyze this snapshot to copy an exact redacted range."
            : "")}
      </p>
    </div>
  );
}
