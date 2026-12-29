/// <reference types="vite/client" />
import * as esbuild from "esbuild-wasm";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
import { unzipSync, strFromU8 } from "fflate";
import ignore from "ignore";
import path from "path-browserify";
import picomatch from "picomatch";
import { sha256 } from "js-sha256";
import { analyzeSources, redact } from "../../packages/core/analyzeSources";
import { createModuleResolver } from "../../packages/core/moduleResolution";
import type { Graph, Snapshot } from "../../packages/core/model";
import { moduleId, transform } from "../../packages/sdk/transform";

export type ProjectCommand =
  | { type: "import"; id: string; files: File[] }
  | { type: "preview" | "forget"; id: string };
export type ImportedProject = { snapshot: Snapshot; graph: Graph };
export type ProjectBundle = { script: string; css: string; element: string };

const maxBytes = 12_000_000;
const paths = {
  ...path,
  matchesGlob: (file: string, glob: string) =>
    picomatch.isMatch(file, glob, { dot: true }),
};
const ignored = [
  "node_modules",
  "dist",
  "build",
  "coverage",
  "vendor",
  "out",
  "generated",
  "*.min.js",
];
const sourcePattern = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const supported = (name: string) =>
  (sourcePattern.test(name) && !/\.d\.[cm]?ts$/i.test(name)) ||
  /\.(?:json|css)$/i.test(name) ||
  /(?:^|\/)index\.html$/i.test(name);
const cleanPath = (name: string) =>
  name.length <= 500 &&
  !/[:\\\u0000-\u001f]/.test(name) &&
  name.split("/").length <= 40 &&
  name.split("/").every((part) => part && part !== "." && part !== "..");
const safeFile = (name: string, rules: ReturnType<typeof ignore>) =>
  cleanPath(name) &&
  redact(name) === name &&
  !rules.ignores(name) &&
  name
    .split("/")
    .every(
      (part) =>
        !part.startsWith(".") &&
        !/^(?:secrets?|credentials?|private[-_]?key)(?:\.|$)/i.test(part),
    );

const imports = new Map<
  string,
  ImportedProject & { files: Map<string, string> }
>();
let compiler: Promise<void> | undefined;

async function readProject(input: File[]) {
  if (!input.length || input.length > 15_000)
    throw Error("Choose a project with at most 15,000 entries.");
  let name = input[0].webkitRelativePath.split("/")[0] || "Imported project";
  const files = new Map<string, string>();
  if (input.length === 1 && /\.zip$/i.test(input[0].name)) {
    const file = input[0];
    if (file.size > 16_000_000)
      throw Error(
        "Choose a ZIP smaller than 16 MB. Leave out dependencies and build output.",
      );
    name = file.name.replace(/\.zip$/i, "");
    let bytes = 0,
      entries = 0;
    const rules = ignore().add(ignored);
    const result = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(entry) {
        if (++entries > 15_000) throw Error("The ZIP has too many entries.");
        const candidate = entry.name;
        if (
          candidate.endsWith("/") ||
          !cleanPath(candidate) ||
          rules.ignores(candidate) ||
          !(supported(candidate) || candidate.endsWith(".gitignore"))
        )
          return false;
        if (entry.originalSize > 1_000_000) return false;
        if ((bytes += entry.originalSize) > maxBytes)
          throw Error("The ZIP contains more than 12 MB of source.");
        return true;
      },
    });
    const names = Object.keys(result);
    const prefix = names[0]?.split("/")[0];
    const strip =
      prefix && names.every((file) => file.startsWith(prefix + "/"))
        ? prefix.length + 1
        : 0;
    for (const [file, content] of Object.entries(result))
      files.set(file.slice(strip), strFromU8(content));
  } else {
    const rules = ignore().add(ignored);
    const ignoreFile = input.find(
      (file) =>
        file.webkitRelativePath === `${name}/.gitignore` && file.size < 50_000,
    );
    if (ignoreFile)
      rules.add(
        (await ignoreFile.text())
          .split(/\r?\n/)
          .filter((line) => !line.startsWith("!")),
      );
    let bytes = 0;
    for (const file of input) {
      const relative = file.webkitRelativePath
        ? file.webkitRelativePath.split("/").slice(1).join("/")
        : file.name;
      if (
        !supported(relative) ||
        !safeFile(relative, rules) ||
        file.size > 1_000_000
      )
        continue;
      if ((bytes += file.size) > maxBytes)
        throw Error(
          "The folder contains more than 12 MB of source. Select a smaller project.",
        );
      files.set(relative, await file.text());
    }
  }
  const rules = ignore().add(ignored);
  const gitignore = files.get(".gitignore");
  if (gitignore && gitignore.length < 50_000)
    rules.add(gitignore.split(/\r?\n/).filter((line) => !line.startsWith("!")));
  for (const [file, contents] of files)
    if (!safeFile(file, rules) || contents.includes("\0")) files.delete(file);
  if (files.size > 2_000)
    throw Error("Choose a project with at most 2,000 source and config files.");
  return { name: redact(name).slice(0, 100) || "Imported project", files };
}

function sources(files: Map<string, string>) {
  const raw = new Map<string, string>(),
    jsonFiles = new Set<string>();
  for (const [file, text] of files) {
    if (file.endsWith(".json")) jsonFiles.add("/" + file);
    else if (sourcePattern.test(file)) raw.set("/" + file, text);
  }
  return {
    raw,
    jsonFiles,
    readConfig: (file: string) => files.get(file.slice(1)),
  };
}

const dependencies: Record<string, string> = {
  react: "React",
  "react-dom": "ReactDOM",
  "react-dom/client": "Client",
  "react/jsx-runtime": "JSX",
};

async function preview(
  imported: ImportedProject & { files: Map<string, string> },
): Promise<ProjectBundle> {
  const { files, graph, snapshot } = imported;
  const html = files.get("index.html") ?? "";
  const scriptTag =
    html.match(/<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>/i) ??
    html.match(
      /<script\b[^>]*\bsrc\s*=[^>]*\btype\s*=\s*["']module["'][^>]*>/i,
    );
  const declared = scriptTag?.[0]
    .match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1]
    ?.replace(/^(?:\.\/|\/)/, "");
  const entry = [
    declared,
    ...["src/main", "src/index", "main", "index"].flatMap((stem) =>
      ["tsx", "jsx", "ts", "js"].map((ext) => stem + "." + ext),
    ),
  ].find((file) => file && files.has(file));
  if (!entry)
    throw Error(
      "No browser entry file found. Include index.html and a React entry such as src/main.tsx. You can still inspect the source.",
    );
  const element =
    html.match(/<div\b[^>]*\bid\s*=\s*["']([\w-]{1,80})["']/i)?.[1] ?? "root";
  const { raw, jsonFiles, readConfig } = sources(files);
  const { resolve } = createModuleResolver(
    raw,
    jsonFiles,
    readConfig,
    paths,
    [],
    () => {},
  );
  const config = JSON.stringify({
    collector: "",
    token: "",
    project: snapshot.project,
    snapshot: snapshot.id,
  });

  await (compiler ??= esbuild
    .initialize({ worker: false, wasmURL })
    .catch((error) => {
      compiler = undefined;
      throw error;
    }));
  const output = await esbuild.build({
    entryPoints: ["/" + entry],
    bundle: true,
    write: false,
    outdir: "/preview",
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    target: "es2022",
    logLevel: "silent",
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.DEV": "false",
      "import.meta.env.PROD": "true",
      "import.meta.env.MODE": '"production"',
    },
    plugins: [
      {
        name: "review-project",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === "entry-point")
              return { path: args.path, namespace: "project" };
            if (
              args.path === moduleId ||
              Object.hasOwn(dependencies, args.path)
            )
              return { path: args.path, namespace: "preview" };
            const relative =
              args.path.startsWith(".") || args.path.startsWith("/");
            const candidate = relative
              ? path.resolve(path.dirname(args.importer), args.path)
              : "";
            const file =
              resolve(args.importer, args.path).file ??
              (files.has(candidate.slice(1)) ? candidate : undefined);
            if (file) return { path: file, namespace: "project" };
            return {
              errors: [
                {
                  text: `Cannot load ${JSON.stringify(args.path.slice(0, 140))}. The browser preview supports local JS/TS/CSS/JSON modules plus React and React DOM.`,
                },
              ],
            };
          });
          build.onLoad({ filter: /.*/, namespace: "preview" }, ({ path }) => ({
            contents:
              path === moduleId
                ? `export const lens = CodeLensPreview.automatic(${config}, [], (spans) => parent.postMessage({ type: 'codelens-preview-spans', spans }, '*'));`
                : `module.exports = CodeLensPreview.${dependencies[path]};`,
          }));
          build.onLoad(
            { filter: /.*/, namespace: "project" },
            ({ path: filename }) => {
              const file = filename.slice(1),
                code = files.get(file)!;
              const loader = /\.tsx$/.test(file)
                ? "tsx"
                : /\.[cm]?ts$/.test(file)
                  ? "ts"
                  : /\.css$/.test(file)
                    ? "css"
                    : /\.json$/.test(file)
                      ? "json"
                      : "jsx";
              const instrumented = sourcePattern.test(file)
                ? transform(code, file, graph)
                : undefined;
              return { contents: instrumented?.code ?? code, loader };
            },
          );
        },
      },
    ],
  });
  return {
    script: output.outputFiles.find((file) => file.path.endsWith(".js"))!.text,
    css:
      output.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "",
    element,
  };
}

self.addEventListener(
  "message",
  async ({ data }: MessageEvent<ProjectCommand & { request: number }>) => {
    const { id, type, request } = data;
    try {
      if (type === "forget") {
        imports.delete(id);
        self.postMessage({ request });
        return;
      }
      if (type === "import") {
        if (imports.size >= 8)
          throw Error(
            "Keep up to eight imported projects in this tab. Remove one to add another.",
          );
        const { name, files } = await readProject(data.files);
        const graph = analyzeSources({
          ...sources(files),
          virtualPath: paths,
          hash: sha256,
          hasVite: ["ts", "js", "mjs"].some((extension) =>
            files.has("vite.config." + extension),
          ),
        });
        graph.id = `${id}-${graph.id.slice(0, 24)}`;
        const snapshot: Snapshot = {
          id: graph.id,
          project: id,
          name,
          stack: graph.stack,
          time: Date.now(),
          version: "Imported",
          url: "",
          recording: 0,
          files: Object.keys(graph.files).length,
        };
        imports.set(snapshot.id, { graph, snapshot, files });
        self.postMessage({
          request,
          value: { graph, snapshot } satisfies ImportedProject,
        });
        return;
      }
      const imported = imports.get(id);
      if (!imported)
        throw Error("Import the project again before running a preview.");
      self.postMessage({ request, value: await preview(imported) });
    } catch (error) {
      self.postMessage({
        request,
        error:
          error instanceof Error
            ? error.message
            : "Could not process that project.",
      });
    }
  },
);
