export function tax(base: number) {
  return Math.round((base * 18) / 100);
}
