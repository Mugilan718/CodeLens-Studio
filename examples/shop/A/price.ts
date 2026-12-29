import type { Backend } from "../../../packages/sdk/server";

import { tax } from "../tax";
export function price(lens: Backend, base: number) {
  const net = base;
  return net + lens.run("tax.ts#tax", () => tax(net));
}
