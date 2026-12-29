import React, { useState } from "react";
export function LocalGuide({
  url,
  run,
}: {
  url: string;
  run: () => Promise<{
    facts?: { text: string; source: string; inferred: boolean }[];
  }>;
}) {
  const [waiting, busy] = useState(false);
  const [lines, set] =
    useState<{ text: string; source: string; inferred: boolean }[]>();
  return (
    <details>
      <summary>Local model · guided explanation</summary>
      <p>
        Send up to 12 relationship records, including relative paths and symbol
        names, to {url}. The model selects which evidence to explain. Only use a
        trusted local provider.
      </p>
      <button
        disabled={waiting}
        onClick={async () => {
          busy(true);
          try {
            set((await run()).facts || []);
          } catch {
            set([]);
          } finally {
            busy(false);
          }
        }}
      >
        {waiting ? "Selecting evidence…" : "Send selected evidence"}
      </button>
      {lines && !lines.length && (
        <p>No verified model selection. Use the static evidence below.</p>
      )}
      {lines?.map((line, i) => (
        <p key={i}>
          {line.inferred ? "Inferred" : "Static"} · {line.text}{" "}
          <small>{line.source}</small>
        </p>
      ))}
    </details>
  );
}
