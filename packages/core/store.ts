import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  compare,
  span,
  type Graph,
  type Snapshot,
  type Trace,
  type Span,
} from "./model";
import { z } from "zod";
export class Store {
  db: DatabaseSync;
  private limit = Math.max(
    2,
    Math.min(500, Math.floor(Number(process.env.LENS_RETENTION) || 500)),
  );
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db
      .exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS projects(project TEXT PRIMARY KEY,root TEXT UNIQUE,name TEXT);
CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY,project TEXT REFERENCES projects ON DELETE CASCADE, version TEXT,url TEXT,time INTEGER,files INTEGER,graph TEXT,token TEXT UNIQUE,recording INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS traces(id TEXT PRIMARY KEY,snapshot TEXT REFERENCES snapshots ON DELETE CASCADE,time INTEGER);
CREATE TABLE IF NOT EXISTS spans(id TEXT PRIMARY KEY,trace TEXT REFERENCES traces ON DELETE CASCADE,started INTEGER,data TEXT);
CREATE INDEX IF NOT EXISTS bytrace ON spans(trace);
CREATE TABLE IF NOT EXISTS comparisons(id TEXT PRIMARY KEY,a TEXT REFERENCES traces ON DELETE CASCADE,b TEXT REFERENCES traces ON DELETE CASCADE,rows TEXT,UNIQUE(a,b));
PRAGMA user_version=1;`);
  }
  save(root: string, name: string, g: Graph, url: string, version: string) {
    this.db
      .prepare("INSERT OR IGNORE INTO projects VALUES(?,?,?)")
      .run(randomUUID(), root, name);
    const project = String(
      this.db.prepare("SELECT project FROM projects WHERE root=?").get(root)!
        .project,
    );
    const snapshot = project + "-" + g.id.slice(0, 24);
    this.db
      .prepare(
        "INSERT INTO snapshots(id,project,version,url,time,files,graph,token) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET time=excluded.time,url=excluded.url,version=excluded.version,graph=excluded.graph",
      )
      .run(
        snapshot,
        project,
        version,
        url,
        Date.now(),
        Object.keys(g.files).length,
        JSON.stringify({ ...g, id: snapshot }),
        randomUUID(),
      );
    const token = String(
      this.db.prepare("SELECT token FROM snapshots WHERE id=?").get(snapshot)!
        .token,
    );
    return { snapshot, project, token };
  }
  list() {
    return this.db
      .prepare(
        "SELECT id,project,name,version,url,time,files,recording, json_extract(graph,'$.stack') as stack,json_extract(graph,'$.head') as head FROM snapshots JOIN projects USING(project) ORDER BY time DESC,snapshots.rowid DESC",
      )
      .all() as unknown as Snapshot[];
  }
  graph(id: string): Graph {
    return JSON.parse(
      String(
        this.db.prepare("SELECT graph FROM snapshots WHERE id=?").get(id)
          ?.graph,
      ),
    );
  }
  ingest(token: string, origin: string | undefined, input: unknown) {
    const row = this.db
      .prepare("SELECT id,project,url,recording FROM snapshots WHERE token=?")
      .get(token);
    if (!row || (origin && origin !== row.url)) throw Error("Unauthorized");
    const batch = z.array(span).min(1).max(64).parse(input);
    if (!row.recording) return;
    const g = this.graph(String(row.id)),
      symbols = new Set(g.nodes.filter((n) => n.ref).map((n) => n.id));
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const s of batch) {
        if (
          s.project !== row.project ||
          s.snapshot !== row.id ||
          !symbols.has(s.symbol) ||
          (s.kind === "action") === !!s.parent ||
          s.id === s.parent
        )
          throw Error("Invalid scope");

        const previous = this.db
          .prepare("SELECT trace FROM spans WHERE id=?")
          .get(s.id);
        if (previous) {
          if (previous.trace !== s.trace) throw Error("Span ID reused");
          continue;
        }
        this.db
          .prepare("INSERT OR IGNORE INTO traces VALUES(?,?,?)")
          .run(s.trace, s.snapshot, Date.now());
        if (
          this.db.prepare("SELECT snapshot FROM traces WHERE id=?").get(s.trace)
            ?.snapshot !== s.snapshot
        )
          throw Error("Scope mismatch");

        if (
          Number(
            this.db
              .prepare("SELECT count(*) n FROM spans WHERE trace=?")
              .get(s.trace)?.n,
          ) >= 256
        )
          throw Error("Trace full");
        this.db
          .prepare("INSERT INTO spans VALUES(?,?,?,?)")
          .run(s.id, s.trace, s.started, JSON.stringify(s));
        this.db
          .prepare("DELETE FROM comparisons WHERE a=? OR b=?")
          .run(s.trace, s.trace);
      }
      this.db.exec(
        `DELETE FROM traces WHERE id IN (SELECT id FROM traces ORDER BY time DESC,rowid DESC LIMIT -1 OFFSET ${this.limit}); COMMIT`,
      );
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  trace(id: string): Trace {
    const snapshot = this.db
      .prepare("SELECT snapshot FROM traces WHERE id=?")
      .get(id)?.snapshot;
    if (!snapshot) throw Error("Unknown session");
    const spans: Span[] = this.db
      .prepare("SELECT data FROM spans WHERE trace=? ORDER BY started,rowid")
      .all(id)
      .map((r) => span.parse(JSON.parse(String(r.data))));
    return { id, snapshot: String(snapshot), spans };
  }
  state() {
    const sessions = this.db
      .prepare("SELECT id FROM traces ORDER BY time DESC,rowid DESC")
      .all()
      .map((r) => this.trace(String(r.id)));
    return {
      projects: this.list(),
      sessions,
      saved: this.db
        .prepare("SELECT id,a,b FROM comparisons ORDER BY rowid DESC")
        .all(),
    };
  }
  diff(a: string, b: string) {
    const left = this.trace(a),
      right = this.trace(b);
    if (left.snapshot.slice(0, 36) !== right.snapshot.slice(0, 36) || a === b)
      throw Error("Choose different sessions in one project");
    const rows = compare(left.spans, right.spans);
    const id = this.db
      .prepare(
        "INSERT INTO comparisons VALUES(?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET rows=excluded.rows RETURNING id",
      )
      .get(randomUUID(), a, b, JSON.stringify(rows))!.id;
    return { id, a, b, rows };
  }
}
