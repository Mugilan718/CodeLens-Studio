import fs from "node:fs";
import path from "node:path";

// Read ordinary local Git metadata only. Do not run git, hooks, filters or
// follow a worktree pointer outside the imported project.
export function readHead(root: string) {
  function read(file: string, limit = 1024) {
    let p = root;
    for (const part of [".git", ...file.split("/")]) {
      if (!/^[\w.-]+$/.test(part) || part === "." || part === "..") return;
      p = path.join(p, part);
      if (!fs.existsSync(p) || fs.lstatSync(p).isSymbolicLink()) return;
    }
    const st = fs.statSync(p);
    if (st.isFile() && st.size <= limit)
      return fs.readFileSync(p, "utf8").trim();
  }
  try {
    const head = read("HEAD");
    if (!head) return;
    const ref = head.startsWith("ref: refs/heads/") ? head.slice(5) : "";
    const hash = ref
      ? read(ref) ||
        read("packed-refs", 1_000_000)
          ?.split(/\r?\n/)
          .find((line) => line.endsWith(" " + ref))
          ?.split(" ")[0]
      : head;
    if (hash && /^(?:[a-f\d]{40}|[a-f\d]{64})$/.test(hash)) return hash;
  } catch {
    return;
  }
}
