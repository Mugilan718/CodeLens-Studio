import type { Snapshot } from "../../packages/core/model";
import type { retest } from "../../packages/core/retest";
import { recordedValue, spanLabel } from "./traceFormat";

type Action = ReturnType<typeof retest>[number];

function markdown(text: string) {
  return text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_\[\]~]/g, "\\$&");
}

export function retestReport(
  earlier: Snapshot,
  later: Snapshot,
  groups: { changed: Action[]; unchanged: Action[]; pending: Action[] },
  actionName: (action: Action) => string,
) {
  const lines = [
    "# Retest report",
    "",
    `Project: ${markdown(later.name)}`,
    `Earlier snapshot: ${markdown(earlier.version)}`,
    `Later snapshot: ${markdown(later.version)}`,
    "",
    `${groups.changed.length} changed · ${groups.unchanged.length} unchanged · ${groups.pending.length} still needs testing`,
    "",
    "Results cover recorded steps, statuses and captured outputs. Unrecorded actions still need checking.",
  ];
  for (const [heading, actions] of [
    ["Changed", groups.changed],
    ["Unchanged", groups.unchanged],
    ["Still needs testing", groups.pending],
  ] as const) {
    lines.push("", `## ${heading}`, "");
    if (!actions.length) lines.push("None.");
    for (const action of actions) {
      const { review } = action;
      lines.push(`### ${markdown(actionName(action))}`, "");
      if (review.status === "pending") {
        lines.push(review.reason, "");
        continue;
      }
      lines.push(
        `${review.changed.length} changed · ${review.unchanged.length} matching steps`,
        "",
      );
      if (review.changed.length) {
        lines.push("**Changed steps**", "");
        for (const { left, right, state } of review.changed) {
          const span = (right ?? left)!;
          const value =
            left && right
              ? `${recordedValue(left)} → ${recordedValue(right)}`
              : recordedValue(span);
          lines.push(
            `- ${markdown(spanLabel(span) || span.kind)} · ${state} · ${markdown(value)}`,
          );
        }
        lines.push("");
      }
      if (review.unchanged.length) {
        lines.push("**Matching steps**", "");
        for (const { right } of review.unchanged)
          lines.push(
            `- ${markdown(spanLabel(right!) || right!.kind)} · ${markdown(recordedValue(right!))}`,
          );
        lines.push("");
      }
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}
