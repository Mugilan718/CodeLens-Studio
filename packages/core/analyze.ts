import ts from "typescript";
import { isRenderProp } from "./jsx";
import { readHead } from "./git";
import { createModuleResolver } from "./moduleResolution";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import ignore from "ignore";
import type { Graph, Item, Ref, Edge } from "./model";
export function redact(s: string, preserveColumns = false) {
  return s
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
      (m) => m.replace(/[^\r\n]/g, "*"),
    )
    .replace(
      /(?:password|secret|token|api[_-]?key|authorization|cookie|credential|private[_-]?key)["']?\s*[:=]\s*(?:["'`][^"'\n`]*["'`]|[^\n,;]*)|(?:sk-|gh[pousr]_|AKIA|Bearer\s+|eyJ)[\w./+-]{8,}|\b\w{1,20}:\/\/[^\s/]+:[^\s/]+@/gi,
      (match) =>
        preserveColumns ? match.replace(/[^\r\n]/g, "*") : "[redacted]",
    );
}
export function analyze(folder: string, exclude: string[] = []): Graph {
  const root = fs.realpathSync(folder),
    start = Date.now(),
    raw = new Map<string, string>(),
    jsonFiles = new Set<string>(),
    gaps: string[] = [],
    nodes: Item[] = [],
    edges: Edge[] = [];
  let bytes = 0,
    entries = 0;
  const check = () => {
    if (
      Date.now() - start > 20000 ||
      entries > 15000 ||
      nodes.length + edges.length > 15000
    )
      throw Error("Analysis limit exceeded. Select a smaller folder.");
  };
  const rules = ignore().add([
    "node_modules",
    "dist",
    "build",
    "coverage",
    "vendor",
    "out",
    "generated",
    "*.min.js",
    "*.pem",
    "*.key",
    ...exclude.filter((s) => !s.startsWith("!")),
  ]);
  const git = path.join(root, ".gitignore");
  if (
    fs.existsSync(git) &&
    fs.lstatSync(git).isFile() &&
    fs.statSync(git).size < 50000
  )
    rules.add(
      fs
        .readFileSync(git, "utf8")
        .split(/\r?\n/)
        .filter((s) => !s.startsWith("!")),
    );
  function scan(dir: string) {
    if (dir.split("/").length > 40) throw Error("Directory depth limit");
    for (const f of fs.readdirSync(path.join(root, dir), {
      withFileTypes: true,
    })) {
      entries++;
      check();
      const p = dir + f.name;
      if (
        f.name.startsWith(".") ||
        f.isSymbolicLink() ||
        redact(p) !== p ||
        /^(?:secrets?|credentials?|private[-_]?key)(?:\.|$)/i.test(f.name) ||
        rules.ignores(p + (f.isDirectory() ? "/" : ""))
      )
        continue;
      if (f.isDirectory()) {
        scan(p + "/");
        continue;
      }
      if (f.isFile() && p.endsWith(".json")) {
        jsonFiles.add("/" + p);
        continue;
      }
      if (
        !f.isFile() ||
        !/[.](?:[cm]?[jt]s|[jt]sx)$/.test(p) ||
        /\.d\.ts$/.test(p)
      )
        continue;
      const full = fs.realpathSync(path.join(root, p));
      if (
        path.relative(root, full).startsWith("..") ||
        path.isAbsolute(path.relative(root, full))
      )
        throw Error("Outside project");
      const size = fs.statSync(full).size;
      if (size > 1000000) {
        gaps.push(p + " oversized");
        continue;
      }
      if ((bytes += size) > 12000000 || raw.size >= 2000)
        throw Error("Project exceeds 12 MB or 2000 files");
      const s = fs.readFileSync(full, "utf8");
      if (!s.includes("\0")) raw.set("/" + p, s);
    }
  }
  scan("");
  if (!raw.size)
    throw Error("No supported JS, JSX, TS or TSX source files found");
  const opts: ts.CompilerOptions = {
    allowJs: true,
    noLib: true,
    types: [],
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
    module: ts.ModuleKind.ESNext,
  };
  const { resolve, configs } = createModuleResolver(
    root,
    raw,
    jsonFiles,
    gaps,
    check,
  );
  const program = ts.createProgram([...raw.keys()], opts, {
    getSourceFile: (p, v) =>
      raw.has(p) ? ts.createSourceFile(p, raw.get(p)!, v, true) : undefined,
    getDefaultLibFileName: () => "",
    writeFile: () => {},
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (p) => p,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (p) => raw.has(p),
    readFile: (p) => raw.get(p),
    resolveModuleNames: (names, file) =>
      names.map((s) => {
        const { file: p } = resolve(file, s);
        return p ? { resolvedFileName: p } : undefined;
      }),
  });
  const checker = program.getTypeChecker(),
    ids = new Map<ts.Node, string>(),
    known = new Set<string>(),
    seen = new Set<string>();
  function ref(n: ts.Node): Ref {
    const sf = n.getSourceFile(),
      a = sf.getLineAndCharacterOfPosition(n.getStart()),
      b = sf.getLineAndCharacterOfPosition(n.end);
    return {
      path: sf.fileName.slice(1),
      start: a.line + 1,
      end: b.line + 1,
      column: a.character,
      endColumn: b.character,
    };
  }
  function add(
    id: string,
    label: string,
    kind: string,
    n?: ts.Node,
    bind = true,
  ) {
    if (id.length > 1024 || redact(id) !== id)
      throw Error(
        "Sensitive or oversized symbol detected. Exclude its module before importing.",
      );
    let key = id,
      k = 1;
    while (known.has(key)) key = id + "~" + ++k;
    known.add(key);
    nodes.push({ id: key, label, kind, ref: n && ref(n) });
    if (n && bind) ids.set(n, key);
    return key;
  }
  function edge(
    from: string,
    to: string,
    kind: string,
    n: ts.Node,
    inferred = false,
  ) {
    const key = JSON.stringify([from, to, kind, n.pos]);
    if (!seen.has(key)) {
      seen.add(key);
      edges.push({ from, to, kind, ref: ref(n), inferred });
    }
  }
  const candidates: { owner: string; path: string; n: ts.Node }[] = [];
  const fetches: Graph["fetches"] = [];
  const asyncCalls: NonNullable<Graph["asyncCalls"]> = [];
  const effects: NonNullable<Graph["effects"]> = [];
  const sources = program.getSourceFiles();
  for (const sf of sources) {
    const file = sf.fileName.slice(1);
    for (const d of program.getSyntacticDiagnostics(sf).slice(0, 5))
      gaps.push(
        file +
          ":" +
          (sf.getLineAndCharacterOfPosition(d.start || 0).line + 1) +
          " parse error",
      );
    add(file, file, "file", sf);
    function walk(n: ts.Node, owner: string) {
      check();
      if (
        ts.isFunctionDeclaration(n) ||
        ts.isArrowFunction(n) ||
        ts.isFunctionExpression(n) ||
        ts.isMethodDeclaration(n)
      ) {
        const variable = ts.isVariableDeclaration(n.parent)
          ? n.parent
          : undefined;
        const name =
          variable?.name.getText() ||
          n.name?.getText() ||
          (ts.isJsxExpression(n.parent) && ts.isJsxAttribute(n.parent.parent)
            ? n.parent.parent.name.getText()
            : "callback");
        const id = add(
          owner + "#" + name,
          name,
          n.asteriskToken
            ? "generator"
            : /^[A-Z]/.test(name)
              ? "component"
              : "function",
          n,
        );
        if (variable) ids.set(variable, id);
        const item = nodes[nodes.length - 1];
        if (ts.isMethodDeclaration(n)) item.method = true;
        for (
          let parent: ts.Node | undefined = n.parent;
          parent;
          parent = parent.parent
        ) {
          if (ts.isClassDeclaration(parent) || ts.isClassExpression(parent)) {
            item.classRef = ref(parent);
            break;
          }
        }
        edge(owner, id, "defines", n);
        owner = id;
      }
      ts.forEachChild(n, (c) => walk(c, owner));
    }
    walk(sf, file);
  }
  function target(n: ts.Node) {
    while (ts.isParenthesizedExpression(n)) n = n.expression;
    let s = checker.getSymbolAtLocation(n);
    if (s && s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    return ids.get(n) || (s?.valueDeclaration && ids.get(s.valueDeclaration));
  }
  function isComponentTag(tag: ts.JsxTagNameExpression) {
    return (
      ts.isPropertyAccessExpression(tag) ||
      (ts.isIdentifier(tag) &&
        !/^[a-z]/.test(tag.text) &&
        !tag.text.includes("-"))
    );
  }
  function reactImport(declaration: ts.Declaration | undefined) {
    for (
      let node: ts.Node | undefined = declaration;
      node;
      node = node.parent
    ) {
      if (ts.isImportDeclaration(node))
        return (
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === "react"
        );
    }
    return false;
  }
  function reactEffect(n: ts.Expression) {
    let name: string | undefined;
    if (ts.isIdentifier(n)) {
      const declaration = checker.getSymbolAtLocation(n)?.declarations?.[0];
      if (
        declaration &&
        ts.isImportSpecifier(declaration) &&
        reactImport(declaration)
      )
        name = (declaration.propertyName ?? declaration.name).text;
    } else if (
      ts.isPropertyAccessExpression(n) &&
      ts.isIdentifier(n.expression)
    ) {
      const declaration = checker.getSymbolAtLocation(n.expression)
        ?.declarations?.[0];
      if (
        declaration &&
        (ts.isImportClause(declaration) || ts.isNamespaceImport(declaration)) &&
        reactImport(declaration)
      )
        name = n.name.text;
    }
    return name === "useEffect" ||
      name === "useLayoutEffect" ||
      name === "useInsertionEffect"
      ? name
      : undefined;
  }
  for (const sf of sources) {
    const file = sf.fileName.slice(1);
    function walk(n: ts.Node, owner: string) {
      check();
      if (ts.isFunctionLike(n)) owner = ids.get(n) || owner;
      if (
        (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) &&
        n.moduleSpecifier &&
        ts.isStringLiteral(n.moduleSpecifier)
      ) {
        const s = n.moduleSpecifier.text,
          { file: p, alias } = resolve(sf.fileName, s);
        if (p) edge(file, p.slice(1), "imports", n);
        else if (alias) gaps.push(file + " unresolved path alias " + s);
        else if (s.startsWith(".")) gaps.push(file + " unresolved import " + s);
        else {
          if (!known.has("pkg:" + s)) add("pkg:" + s, s, "external");
          edge(file, "pkg:" + s, "imports", n);
        }
      }
      if (ts.isCallExpression(n)) {
        const exp = n.expression,
          t = target(exp);
        const hook = reactEffect(exp);
        const setup = n.arguments[0];
        if (
          hook &&
          setup &&
          !ts.isOptionalChain(n) &&
          !ts.isSpreadElement(setup)
        ) {
          const setupId = add(
            owner + "#effect:" + hook,
            hook + " setup",
            "react-effect",
            setup,
            false,
          );
          const cleanup = add(
            setupId + "#cleanup",
            hook + " cleanup",
            "react-effect",
            setup,
            false,
          );
          edge(owner, setupId, "registers effect", setup);
          edge(setupId, cleanup, "may return cleanup", setup, true);
          effects.push({ ref: ref(setup), setup: setupId, cleanup });
        }
        if (
          n.arguments.length &&
          !n.arguments.some(ts.isSpreadElement) &&
          !ts.isOptionalChain(n)
        ) {
          const method =
            ts.isPropertyAccessExpression(exp) &&
            exp.expression.kind !== ts.SyntaxKind.SuperKeyword &&
            (exp.name.text === "then" ||
              exp.name.text === "catch" ||
              exp.name.text === "finally")
              ? exp.name.text
              : undefined;
          const timer =
            ts.isIdentifier(exp) &&
            /^(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)$/.test(
              exp.text,
            ) &&
            !checker.getSymbolAtLocation(exp)
              ? exp.text
              : undefined;
          if (method || timer) {
            const callbacks = n.arguments
              .slice(0, method === "then" ? 2 : 1)
              .map((arg, i) => {
                const label =
                  (method || timer) +
                  (method === "then"
                    ? i
                      ? " rejection callback"
                      : " fulfillment callback"
                    : " callback");
                const id = add(
                  owner + "#async:" + label,
                  label,
                  "async-callback",
                  arg,
                  false,
                );
                edge(owner, id, "schedules", arg, true);
                return id;
              });
            asyncCalls.push({ ref: ref(n), method, callbacks });
          }
        }
        if (/sx$/.test(file) || exp.getText() === "fetch") {
          for (const arg of n.arguments)
            if (ts.isStringLiteral(arg) && arg.text.startsWith("/"))
              candidates.push({
                owner: owner.split("#callback")[0],
                path: arg.text,
                n: arg,
              });
        }
        if (
          ts.isIdentifier(exp) &&
          exp.text === "fetch" &&
          !checker.getSymbolAtLocation(exp)
        )
          fetches.push({ owner, ref: ref(n) });
        if (t) edge(owner, t, "calls", n);
        else if (
          ts.isPropertyAccessExpression(exp) &&
          /^(app|router|api)$/.test(exp.expression.getText()) &&
          /^(get|post|put|delete|patch)$/.test(exp.name.text) &&
          n.arguments[0] &&
          ts.isStringLiteral(n.arguments[0])
        ) {
          const label = exp.name.text.toUpperCase() + " " + n.arguments[0].text;
          const id = add(file + "#" + label, label, "route", n);
          edge(owner, id, "registers", n);
          for (const a of n.arguments.slice(1)) {
            const h = target(a);
            if (h) edge(id, h, "handles", a);
          }
        } else gaps.push(file + ":" + ref(n).start + " unresolved call");
      }
      if (
        ts.isJsxAttribute(n) &&
        ts.isIdentifier(n.name) &&
        !/^(key|ref)$/.test(n.name.text) &&
        n.initializer &&
        ts.isJsxExpression(n.initializer) &&
        n.initializer.expression
      ) {
        const t = target(n.initializer.expression);
        const tag = n.parent.parent;
        if (isComponentTag(tag.tagName)) {
          const render = isRenderProp(n.name.text);
          const label =
            n.name.text + (render ? " render callback" : " callback prop");
          const id = add(
            owner + "#prop:" + label,
            label,
            render ? "render-callback" : "event-binding",
            n,
            false,
          );
          edge(
            owner,
            id,
            render ? "passes render callback" : "passes callback prop",
            n,
          );
          if (t) edge(id, t, "references callback", n);
        }
        if (/^on[A-Z]/.test(n.name.text) && t) edge(owner, t, "handles", n);
        else if (/^on[A-Z]/.test(n.name.text)) {
          if (
            (ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag)) &&
            /^[a-z][\w-]*$/.test(tag.tagName.getText())
          ) {
            const label = n.name.getText() + " binding";
            const id = add(
              owner + "#event:" + label,
              label,
              "event-binding",
              n,
              false,
            );
            edge(owner, id, "binds event", n);
          }
          gaps.push(
            file + ":" + ref(n).start + " unresolved JSX handler target",
          );
        }
      }
      if (
        ts.isJsxExpression(n) &&
        n.expression &&
        !n.dotDotDotToken &&
        ts.isJsxElement(n.parent) &&
        isComponentTag(n.parent.openingElement.tagName)
      ) {
        const label = "function child";
        const id = add(
          owner + "#render:" + label,
          label,
          "render-callback",
          n,
          false,
        );
        edge(owner, id, "passes render callback", n, true);
        const t = target(n.expression);
        if (t) edge(id, t, "references callback", n);
      }
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        const t = target(n.tagName);
        if (t) edge(owner, t, "renders", n);
      }
      if (
        ts.isJsxSpreadAttribute(n) &&
        (isComponentTag(n.parent.parent.tagName) ||
          /^[a-z][\w-]*$/.test(n.parent.parent.tagName.getText()))
      ) {
        const tag = n.parent.parent.tagName;
        const custom = isComponentTag(tag);
        const label =
          tag.getText() + (custom ? " spread callbacks" : " spread handlers");
        const id = add(
          owner + "#event:" + label,
          label,
          "event-binding",
          n,
          false,
        );
        edge(
          owner,
          id,
          custom ? "spreads callback props" : "spreads event props",
          n,
          true,
        );
        if (custom) {
          const label = tag.getText() + " spread render callbacks";
          const render = add(
            owner + "#render:" + label,
            label,
            "render-callback",
            n,
            false,
          );
          edge(owner, render, "spreads render callbacks", n, true);
        }
      }
      ts.forEachChild(n, (c) => walk(c, owner));
    }
    walk(sf, file);
  }
  const routes = nodes.filter((n) => n.kind === "route");
  for (const c of candidates) {
    check();
    const matches = routes.filter((r) => r.label.split(" ")[1] === c.path);
    if (matches.length === 1 && known.has(c.owner))
      edge(c.owner, matches[0].id, "possible request", c.n, true);
  }
  const files = Object.fromEntries(
    [...raw].map(([p, s]) => [p.slice(1), redact(s, true)]),
  );
  const id = createHash("sha256")
    .update(JSON.stringify([...raw, ...configs].sort()))
    .digest("hex");
  if (!nodes.some((n) => n.kind === "route" || n.kind === "component"))
    gaps.unshift(
      "No recognizable React component or Express route. Static JS/TS only.",
    );
  const stack = [
    Object.keys(files).some((p) => /\.([cm]?ts|tsx)$/.test(p))
      ? "TypeScript"
      : "JavaScript",
    known.has("pkg:react") ? "React" : "",
    known.has("pkg:express") ? "Express" : "",
    fs.existsSync(path.join(root, "vite.config.ts")) ||
    fs.existsSync(path.join(root, "vite.config.js")) ||
    fs.existsSync(path.join(root, "vite.config.mjs"))
      ? "Vite"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    id,
    configHashes: Object.fromEntries(
      [...configs].map(([p, s]) => [
        p.slice(1),
        createHash("sha256").update(s).digest("hex"),
      ]),
    ),
    nodes,
    edges,
    files,
    sourceColumnsPreserved: true,
    stack,
    gaps: [...new Set(gaps.map((gap) => redact(gap)))],
    head: readHead(root),
    hashes: Object.fromEntries(
      [...raw].map(([p, s]) => [
        p.slice(1),
        createHash("sha256").update(s).digest("hex"),
      ]),
    ),
    fetches,
    asyncCalls,
    effects,
  };
}
