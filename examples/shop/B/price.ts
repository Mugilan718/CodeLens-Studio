import type { Backend } from "../../../packages/sdk/server";
function discount(base: number) {
  return Math.round((base * 90) / 100);
}
import { tax } from "../tax";
export function price(lens: Backend, base: number) {
  const net = lens.run("B/price.ts#discount", () => discount(base));
  return net + lens.run("tax.ts#tax", () => tax(net));
}
