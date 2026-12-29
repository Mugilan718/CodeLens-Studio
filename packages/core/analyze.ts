import { readHead } from "./git";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import ignore from "ignore";
import type { Graph } from "./model";
import { analyzeSources, redact } from "./analyzeSources";

export { redact } from "./analyzeSources";

export function analyze(folder: string, exclude: string[] = []): Graph {
  const root = fs.realpathSync(folder),
    raw = new Map<string, string>(),
    jsonFiles = new Set<string>(),
    gaps: string[] = [];
  const start = Date.now();
  let bytes = 0,
    entries = 0;
  const check = () => {
    if (Date.now() - start > 20000 || entries > 15000)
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
  return analyzeSources({
    raw,
    jsonFiles,
    gaps,
    start,
    virtualPath: path.posix,
    hasVite: ["ts", "js", "mjs"].some((ext) =>
      fs.existsSync(path.join(root, "vite.config." + ext)),
    ),
    head: readHead(root),
    hash: (text) => createHash("sha256").update(text).digest("hex"),
    readConfig(file) {
      const real = fs.realpathSync(path.join(root, file));
      if (
        path.relative(root, real).split(path.sep).join("/") !== file.slice(1) ||
        fs.statSync(real).size > 128 * 1024
      )
        return;
      return fs.readFileSync(real, "utf8");
    },
  });
}
