import ts from "typescript";
import MagicString from "magic-string";
import type { Graph, Ref } from "../core/model";
export const moduleId = "virtual:codelens-runtime";
function pos(r: Ref) {
  return r.start + ":" + r.column;
}
function range(r: Ref) {
  return pos(r) + "-" + r.end + ":" + r.endColumn;
}
export function transform(code: string, file: string, g: Graph) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edges = g.edges.filter((e) => e.ref.path === file);
  const targets = (kind: string) =>
    new Map(
      edges.filter((e) => e.kind === kind).map((e) => [pos(e.ref), e.to]),
    );
  const handlers = targets("handles"),
    calls = targets("calls");
  const bindings = targets("binds event");
  const spreads = targets("spreads event props");
  const callbackProps = targets("passes callback prop");
  const callbackSpreads = targets("spreads callback props");
  const renderProps = targets("passes render callback");
  const renderSpreads = targets("spreads render callbacks");
  const effects = new Map(
    (g.effects ?? [])
      .filter((site) => site.ref.path === file)
      .map((site) => [range(site.ref), site]),
  );
  const asyncCalls = new Map(
    (g.asyncCalls ?? [])
      .filter((site) => site.ref.path === file)
      .map((site) => [range(site.ref), site]),
  );
  const requests = new Map(
    g.fetches
      .filter((r) => r.ref.path === file)
      .map((r) => [pos(r.ref), r.owner]),
  );
  if (
    !handlers.size &&
    !bindings.size &&
    !spreads.size &&
    !callbackProps.size &&
    !callbackSpreads.size &&
    !renderProps.size &&
    !effects.size &&
    !calls.size &&
    !requests.size &&
    !asyncCalls.size
  )
    return;
  const at = (n: ts.Node) => {
    const p = source.getLineAndCharacterOfPosition(n.getStart());
    return p.line + 1 + ":" + p.character;
  };
  const nodeRange = (n: ts.Node) => {
    const end = source.getLineAndCharacterOfPosition(n.end);
    return at(n) + "-" + (end.line + 1) + ":" + end.character;
  };
  let sdk = "__codeLens";
  while (code.includes(sdk)) sdk += "_";
  const ctx = sdk + "Scope",
    out = new MagicString(code);
  let count = 0;
  const functions = new Set<ts.Block | ts.Expression>();
  const safe = new Set(
    g.nodes
      .filter((n) => n.kind === "function" && n.id.length <= 300)
      .map((n) => n.id),
  );
  const closes: { node: ts.Node; end: string }[] = [];
  function wrap(node: ts.Node, prefix: string, end: string) {
    out.appendLeft(node.getStart(), prefix);
    closes.push({ node, end });
    count++;
  }
  function walk(n: ts.Node, body?: ts.Block | ts.Expression) {
    if (ts.isFunctionLike(n)) {
      body =
        (ts.isArrowFunction(n) ||
          ts.isFunctionExpression(n) ||
          ts.isFunctionDeclaration(n) ||
          ts.isMethodDeclaration(n)) &&
        !n.asteriskToken
          ? n.body
          : undefined;
    }
    if (ts.isJsxSpreadAttribute(n)) {
      const custom = callbackSpreads.get(at(n));
      const id = custom ?? spreads.get(at(n));
      const render = renderSpreads.get(at(n));
      if (id && id.length <= 300)
        wrap(
          n.expression,
          sdk + ".spread(" + JSON.stringify(id) + ",",
          custom
            ? ",true" +
                (render && render.length <= 300
                  ? "," + JSON.stringify(render)
                  : "") +
                ")"
            : ")",
        );
    }
    if (ts.isJsxExpression(n) && n.expression) {
      const render = renderProps.get(
        at(ts.isJsxAttribute(n.parent) ? n.parent : n),
      );
      if (render && render.length <= 300)
        wrap(
          n.expression,
          sdk + ".render(" + JSON.stringify(render) + ",",
          ")",
        );
    }
    if (ts.isCallExpression(n) && n.arguments[0]) {
      const site = effects.get(nodeRange(n.arguments[0]));
      if (site && site.setup.length <= 300 && site.cleanup.length <= 300)
        wrap(
          n.arguments[0],
          sdk +
            ".effect(" +
            JSON.stringify(site.setup) +
            "," +
            JSON.stringify(site.cleanup) +
            ",",
          ")",
        );
    }
    if (
      ts.isJsxAttribute(n) &&
      n.initializer &&
      ts.isJsxExpression(n.initializer) &&
      n.initializer.expression
    ) {
      const prop = callbackProps.get(at(n));
      const definition = handlers.get(at(n)),
        id =
          prop ??
          (definition && safe.has(definition)
            ? definition
            : bindings.get(at(n))),
        tag = n.parent.parent;
      if (
        id &&
        id.length <= 300 &&
        (ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag)) &&
        (prop ||
          (/^[a-z][\w-]*$/.test(tag.tagName.getText()) &&
            /^on[A-Z]/.test(n.name.getText())))
      ) {
        wrap(
          n.initializer.expression,
          sdk + (prop ? ".prop(" : ".handler(") + JSON.stringify(id) + ",",
          prop && !/^on[A-Z]/.test(n.name.getText()) ? ",true)" : ")",
        );
      }
    }
    if (body && ts.isCallExpression(n) && n.getStart() >= body.getStart()) {
      const site = asyncCalls.get(nodeRange(n));
      if (site && site.callbacks.every((id) => id.length <= 300)) {
        if (site.method && ts.isPropertyAccessExpression(n.expression)) {
          const receiver = n.expression.expression;
          wrap(
            receiver,
            sdk + ".promise(" + ctx + ",",
            "," +
              JSON.stringify(site.method) +
              "," +
              JSON.stringify(site.callbacks) +
              ")",
          );
          out.remove(receiver.end, n.expression.end);
          functions.add(body);
        } else if (!site.method && n.arguments[0]) {
          wrap(
            n.arguments[0],
            sdk +
              ".callback(" +
              ctx +
              "," +
              JSON.stringify(site.callbacks[0]) +
              ",",
            ")",
          );
          functions.add(body);
        }
      }
    }
    if (
      body &&
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      !n.questionDotToken &&
      n.getStart() >= body.getStart()
    ) {
      const id = calls.get(at(n)),
        fetchOwner = requests.get(at(n));
      if (
        fetchOwner &&
        n.arguments.length &&
        fetchOwner.length <= 300 &&
        n.expression.text === "fetch"
      ) {
        out.overwrite(
          n.expression.getStart(),
          n.expression.end,
          sdk + ".request",
        );
        out.appendLeft(
          n.arguments[0].getStart(),
          ctx + "," + JSON.stringify(fetchOwner) + ",",
        );
        functions.add(body);
        count++;
      } else if (
        id &&
        safe.has(id) &&
        !n.typeArguments &&
        n.expression.text !== "eval"
      ) {
        wrap(
          n.expression,
          sdk + ".call(" + ctx + "," + JSON.stringify(id) + ",",
          ")",
        );
        functions.add(body);
      }
    }
    ts.forEachChild(n, (c) => walk(c, body));
  }
  walk(source);
  if (!count) return;
  for (const body of functions) {
    const declaration = "const " + ctx + "=" + sdk + ".current();";
    if (ts.isBlock(body)) {
      let offset = body.getStart() + 1;
      for (const stmt of body.statements) {
        if (
          !ts.isExpressionStatement(stmt) ||
          !ts.isStringLiteral(stmt.expression)
        )
          break;
        offset = stmt.end;
      }
      out.prependLeft(offset, ";" + declaration);
    } else {
      out.prependLeft(body.getStart(), "{" + declaration + "return (");
      closes.push({ node: body, end: ");}" });
    }
  }
  for (const { node, end } of closes.sort(
    (a, b) => b.node.getStart() - a.node.getStart(),
  ))
    out.appendLeft(node.end, end);
  out.append(
    "\nimport {lens as " + sdk + "} from " + JSON.stringify(moduleId) + ";\n",
  );
  return {
    code: out.toString(),
    map: out.generateMap({ source: file, includeContent: true, hires: true }),
    count,
  };
}
