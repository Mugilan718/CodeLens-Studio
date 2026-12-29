export function isRenderProp(name: string) {
  return name === "children" || /^render(?:$|[A-Z])/.test(name);
}
