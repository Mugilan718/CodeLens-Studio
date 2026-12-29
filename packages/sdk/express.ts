import fs from "node:fs";
import type { Graph } from "../core/model";
import { backend } from "./server";

export function codeLensExpress(file: string) {
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  const { plan }: { plan: Graph } = JSON.parse(
    fs.readFileSync(file + ".plan", "utf8"),
  );
  if (config.snapshot !== config.project + "-" + plan.id.slice(0, 24))
    throw Error("CodeLens configuration does not match analysis plan");
  const routes: Record<string, string> = Object.create(null);
  const duplicates = new Set<string>();
  for (const node of plan.nodes) {
    if (
      node.kind !== "route" ||
      /[:*?]/.test(node.label) ||
      node.id.length > 300
    )
      continue;
    if (routes[node.label]) duplicates.add(node.label);
    routes[node.label] = node.id;
  }
  for (const label of duplicates) delete routes[label];
  return backend(config, routes);
}
