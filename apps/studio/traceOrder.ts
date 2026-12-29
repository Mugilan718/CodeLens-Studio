import type { Span } from "../../packages/core/model";

// Preserve parent-before-child causality. For independent spans, use their
// recorded start times, with the incoming order as the stable tie-breaker.
export function orderSpans(spans: Span[]) {
  const remaining = [...spans].sort((a, b) => a.started - b.started);
  const ids = new Set(spans.map((span) => span.id));
  const emitted = new Set<string>();
  const ordered: Span[] = [];
  while (remaining.length) {
    const ready = remaining.findIndex(
      (span) =>
        !span.parent || !ids.has(span.parent) || emitted.has(span.parent),
    );
    if (ready === -1) return [...ordered, ...remaining];
    const [span] = remaining.splice(ready, 1);
    ordered.push(span);
    emitted.add(span.id);
  }
  return ordered;
}
