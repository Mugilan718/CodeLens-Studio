import type { Span } from "../../packages/core/model";

export function recordedValue(span: Span) {
  return [
    span.status,
    span.error,
    span.http && `HTTP ${span.http}`,
    span.total !== undefined && `₹${span.total}`,
    span.count !== undefined && `Count ${span.count}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const spanLabel = (span: Span) => span.symbol.split("#").at(-1);
