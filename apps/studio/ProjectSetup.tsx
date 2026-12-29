import React from "react";
import { Activity, ChevronRight, Terminal } from "lucide-react";
import type { Snapshot } from "../../packages/core/model";

export function ProjectSetup({
  sample,
  openSample,
  revealGuide = false,
  webDemo = false,
}: {
  sample?: Snapshot;
  openSample: (snapshot: Snapshot) => void;
  revealGuide?: boolean;
  webDemo?: boolean;
}) {
  return (
    <section className="project-setup" aria-labelledby="project-setup-title">
      <h2 id="project-setup-title">Get started</h2>
      <div className="setup-sample">
        <div>
          <h3>
            <Activity aria-hidden="true" /> Try a sample trace
          </h3>
          {sample && webDemo ? (
            <p>
              Open the recorded Parcel Desk trace to follow a React action to
              its Express route.
            </p>
          ) : sample ? (
            <p>
              Open Parcel Desk from Live trace and click{" "}
              <strong>Receive</strong> to follow a React action to its Express
              route.
            </p>
          ) : (
            <p>
              Run <span className="setup-code">npm run demo</span> from CodeLens
              to start Studio with the bundled sample apps.
            </p>
          )}
        </div>
        {sample && (
          <button className="primary" onClick={() => openSample(sample)}>
            Try Parcel Desk <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
      <details className="setup-guide" open={revealGuide || undefined}>
        <summary>
          <Terminal aria-hidden="true" />{" "}
          {webDemo ? "Run CodeLens locally" : "Connect your own project"}
        </summary>
        <p>
          Studio reads source during analysis. Run only local projects you
          trust.
        </p>
        <ol>
          <li>
            <strong>Analyze the project</strong>
            <p>
              From the CodeLens folder, run the command below. Use your Vite
              root and the exact local origin you will open in your browser.
              Omit the URL for source analysis alone.
            </p>
            <pre className="command">
              {'npm run analyze -- "D:\\path\\to\\app" http://127.0.0.1:5173'}
            </pre>
          </li>
          <li>
            <strong>Enable the Vite plugin</strong>
            <p>
              Import <span className="setup-code">codeLens</span> from the local
              file URL printed by the analyzer. Add{" "}
              <span className="setup-code">codeLens()</span> before the React
              plugin in your Vite plugins array. Keep Vite on the registered
              loopback address and use a fixed port.
            </p>
          </li>
          <li>
            <strong>Start the app and record</strong>
            <p>
              In the app’s terminal, set{" "}
              <span className="setup-code">LENS_CONFIG</span> to the absolute
              JSON path printed by the analyzer. Then start your app. In Studio,
              select its snapshot and open <strong>Live trace</strong>. Perform
              an action in the app to see its trace.
            </p>
          </li>
        </ol>
        <p className="setup-note">
          After editing the app, rerun analysis and restart Vite with the new
          configuration. Keep the SDK configuration private. For optional
          Express correlation, see{" "}
          <span className="setup-code">docs/automatic.md</span> in CodeLens.
        </p>
      </details>
    </section>
  );
}
