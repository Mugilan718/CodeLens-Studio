import { useState, type Ref } from "react";
import {
  Activity,
  ArrowRight,
  FolderOpen,
  GitCompareArrows,
  Network,
  Search,
} from "lucide-react";
import "./help.css";

const questions = [
  {
    question: "Why are there no traces?",
    answer:
      "Select your instrumented snapshot in Live trace and check that recording is on. Start the app with that snapshot’s LENS_CONFIG, open its registered address, then perform a supported action such as a button click. Static snapshots show source and architecture only.",
  },
  {
    question: "Which applications can I connect?",
    answer:
      "CodeLens analyzes local JavaScript and TypeScript projects. For automatic browser tracing, use the CodeLens development plugin with React and Vite. Add the Express adapter to connect server activity to browser requests.",
  },
  {
    question: "What do the different connections on the map mean?",
    answer:
      "Static connections come from source analysis. Inferred connections are estimates. Observed connections come from a recorded trace. Failed spans have a distinct line pattern and label. Partial traces can contain gaps where CodeLens couldn’t link activity.",
  },
  {
    question: "What should I do after editing my project?",
    answer:
      "Analyze the project again, set LENS_CONFIG to the newly printed configuration path, and restart the instrumented app. Select the new snapshot in Studio. Your previous snapshots and traces remain available for comparison until you delete them.",
  },
  {
    question: "What’s the difference between Compare and Changes?",
    answer:
      "Compare shows added, removed, or changed steps across two recorded sessions. Changes compares source snapshots and lets you inspect how a changed symbol could affect other code.",
  },
  {
    question: "Where are my source and traces stored?",
    answer:
      "CodeLens stores analyzed source and traces on your machine, in the .data directory by default. You can delete snapshots from Projects and sessions from Live trace. Review anything you export before sharing it.",
  },
  {
    question: "Do I need an account or an AI key?",
    answer:
      "Open the local Studio in your browser and use the main tools directly. Project analysis, tracing, playback, and comparison work with the local CodeLens server.",
  },
  {
    question: "How do I navigate with the keyboard?",
    answer:
      "Press Tab to reach the Skip to workspace and Skip to source inspector links, then Enter to follow one. Use Tab to focus the Architecture graph and the arrow keys to pan it. On desktop, focus a panel divider and use Left or Right Arrow to resize it.",
  },
];

export function Help({
  contentRef,
  trySample,
  connect,
  webDemo = false,
}: {
  contentRef: Ref<HTMLElement>;
  trySample?: () => void;
  connect: () => void;
  webDemo?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLowerCase();
  const visible = questions.filter(({ question, answer }) =>
    query
      .split(/\s+/)
      .every((term) => `${question} ${answer}`.toLowerCase().includes(term)),
  );

  return (
    <main
      className="help-page"
      id="studio-content"
      ref={contentRef}
      tabIndex={-1}
    >
      <header className="help-header">
        <div>
          <h1>Help</h1>
          <p>
            {webDemo
              ? "Explore the bundled recordings or find answers while you work."
              : "Record your first trace or find answers while you work."}
          </p>
        </div>
        <nav className="help-links" aria-label="Help topics">
          <a href="#help-guide">How to use</a>
          <a href="#help-faq">FAQ</a>
        </nav>
      </header>

      <section
        className="help-guide"
        id="help-guide"
        aria-labelledby="help-guide-title"
        tabIndex={-1}
      >
        <h2 id="help-guide-title">How to use CodeLens</h2>
        <div className="help-guide-grid">
          <article className="work-card help-step">
            <h3>
              <Activity aria-hidden="true" />{" "}
              {webDemo ? "Explore a sample trace" : "Record a sample trace"}
            </h3>
            {webDemo ? (
              <p>
                Open Parcel Desk to inspect recorded actions. Choose a step in
                the timeline to see its source.
              </p>
            ) : (
              <ol>
                <li>
                  In Live trace, choose <strong>Open Automatic</strong> to open
                  Parcel Desk.
                </li>
                <li>
                  Click <strong>Receive</strong> in the app, then return to
                  Studio.
                </li>
                <li>
                  Select a step in the execution timeline to see its source.
                </li>
              </ol>
            )}
            {trySample ? (
              <button className="primary" onClick={trySample}>
                Try Parcel Desk <ArrowRight aria-hidden="true" />
              </button>
            ) : (
              <p className="help-hint">
                Start Studio with <code>npm run demo</code> to load Parcel Desk.
              </p>
            )}
          </article>
          <article className="work-card help-step">
            <h3>
              <Network aria-hidden="true" /> Follow an action through the code
            </h3>
            <p>
              Open <strong>Architecture</strong> and choose a recording in{" "}
              <strong>Map trace</strong>. Select <strong>Play trace</strong> to
              follow the recorded steps in order. The inspector highlights the
              code for the current step. Use <strong>Files</strong> to browse
              the source by module.
            </p>
          </article>
          <article className="work-card help-step">
            <h3>
              <GitCompareArrows aria-hidden="true" /> Compare two runs
            </h3>
            <p>
              {webDemo
                ? "Choose the Field Supply sample to compare its recorded checkouts. In "
                : "Record the same action in two versions of your app. In "}
              <strong>Compare</strong>, pick a baseline and a candidate, then
              choose <strong>Compare sessions</strong>. Use{" "}
              <strong>Show unchanged</strong> to reveal matching steps.
            </p>
          </article>
          <article className="work-card help-step">
            <h3>
              <FolderOpen aria-hidden="true" />{" "}
              {webDemo ? "Open your own app" : "Connect your own app"}
            </h3>
            <p>
              {webDemo
                ? "In Projects, choose a folder or ZIP to inspect JavaScript or TypeScript. Open Live trace and select Run preview for a supported React front end."
                : "Analyze a local project, configure the CodeLens plugin, and run your development server. Open the setup instructions for the commands and configuration."}
            </p>
            <button onClick={connect}>
              Open project setup <ArrowRight aria-hidden="true" />
            </button>
          </article>
        </div>
      </section>

      <section
        className="work-card help-faq"
        id="help-faq"
        aria-labelledby="help-faq-title"
        tabIndex={-1}
      >
        <div className="section-heading">
          <h2 id="help-faq-title">Frequently asked questions</h2>
          <label className="search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              aria-label="Search FAQ"
              placeholder="Search questions"
            />
          </label>
        </div>
        <p className="sr-only" role="status">
          {query &&
            (visible.length === 1
              ? "1 matching question"
              : `${visible.length} matching questions`)}
        </p>
        {visible.length === 0 && (
          <p className="help-hint">
            No matching questions. Try a different search.
          </p>
        )}
        {visible.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
    </main>
  );
}
