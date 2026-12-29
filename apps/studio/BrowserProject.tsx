import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ImportedProject, ProjectBundle } from "./projectWorker";

export function ProjectImport({
  onImport,
}: {
  onImport: (project: ImportedProject) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const folder = useRef<HTMLInputElement>(null);
  const zip = useRef<HTMLInputElement>(null);
  useEffect(() => {
    folder.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const { importProject } = await import("./projectClient");
      await onImport(await importProject(files));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not open the project.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="project-setup browser-import"
      aria-labelledby="browser-import-heading"
    >
      <h2 id="browser-import-heading">Open your own project</h2>
      <p>
        Choose a folder or ZIP to inspect JavaScript and TypeScript. Run a
        preview to trace supported React projects. CodeLens analyzes the files
        in this tab.
      </p>
      <div className="bar">
        <button
          className="primary"
          disabled={busy}
          onClick={() => folder.current?.click()}
        >
          Choose project folder
        </button>
        <button disabled={busy} onClick={() => zip.current?.click()}>
          Choose project ZIP
        </button>
        <a
          href={`${import.meta.env.BASE_URL}assets/codelens-react-counter.zip`}
          download="codelens-react-counter.zip"
        >
          Download sample React ZIP
        </a>
        <input
          hidden
          type="file"
          multiple
          ref={folder}
          onChange={(event) => void choose(event)}
        />
        <input
          hidden
          type="file"
          accept=".zip,application/zip"
          ref={zip}
          onChange={(event) => void choose(event)}
        />
      </div>
      <p>
        To try the sample, import the downloaded ZIP, open Live trace, and
        select Run preview.
      </p>
      {busy && <p role="status">Analyzing source files…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function encode(text: string) {
  const bytes = new TextEncoder().encode(text);
  let code = "";
  for (let i = 0; i < bytes.length; i += 8192)
    code += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(code);
}

function previewDocument(bundle: ProjectBundle, runtime: string) {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' data:; img-src data:; form-action 'none'; base-uri 'none'">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="data:text/css;base64,${encode(bundle.css)}"></head>
    <body><div id="${bundle.element}"></div>
    <script nonce="${nonce}">addEventListener('error', () => parent.postMessage({type:'codelens-preview-error'}, '*')); addEventListener('unhandledrejection', () => parent.postMessage({type:'codelens-preview-error'}, '*'));</script>
    <script nonce="${nonce}" src="data:text/javascript;base64,${encode(runtime)}"></script>
    <script nonce="${nonce}" src="data:text/javascript;base64,${encode(bundle.script)}"></script></body></html>`;
}

export function BrowserPreview({
  snapshot,
  onSpans,
}: {
  snapshot: string;
  onSpans: (input: unknown) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [contents, setContents] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function message(event: MessageEvent) {
      if (
        !frame.current ||
        event.source !== frame.current.contentWindow ||
        event.origin !== "null"
      )
        return;
      if (event.data?.type === "codelens-preview-spans")
        onSpans(event.data.spans);
      if (event.data?.type === "codelens-preview-error")
        setError(
          "The project threw an error in the preview. Recorded actions can still appear below.",
        );
    }
    window.addEventListener("message", message);
    return () => window.removeEventListener("message", message);
  }, [onSpans]);

  async function run() {
    setBusy(true);
    setError("");
    try {
      const { buildPreview } = await import("./projectClient");
      const response = fetch(
        `${import.meta.env.BASE_URL}assets/preview-runtime.js`,
      );
      const [bundle, runtime] = await Promise.all([
        buildPreview(snapshot),
        response.then((result) => {
          if (!result.ok)
            throw Error(
              "Could not load the preview runtime. Refresh and try again.",
            );
          return result.text();
        }),
      ]);
      setContents(previewDocument(bundle, runtime));
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not build the project preview.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="work-card project-preview"
      aria-labelledby="project-preview-heading"
    >
      <h2 id="project-preview-heading">Browser preview</h2>
      <p>
        Run a trusted React front end and interact with it to record traces
        below. The preview supports React, React DOM, and local JS, TS, CSS, and
        JSON modules.
      </p>
      <p>
        Network requests, backend servers, and custom npm dependencies require a
        separate development environment.
      </p>
      <div className="bar">
        {contents ? (
          <button onClick={() => setContents("")}>Stop preview</button>
        ) : (
          <button
            className="primary"
            disabled={busy}
            onClick={() => void run()}
          >
            Run preview
          </button>
        )}
      </div>
      {busy && <p role="status">Building the browser preview…</p>}
      {error && <p role="alert">{error}</p>}
      {contents && (
        <iframe
          ref={frame}
          title="Imported React project preview"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={contents}
        />
      )}
    </section>
  );
}
