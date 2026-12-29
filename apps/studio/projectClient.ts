import type {
  ImportedProject,
  ProjectBundle,
  ProjectCommand,
} from "./projectWorker";

let worker: Worker | undefined;
let request = 0;

function send<T>(command: ProjectCommand): Promise<T> {
  const target = (worker ??= new Worker(
    new URL("./projectWorker.ts", import.meta.url),
    { type: "module" },
  ));
  const number = ++request;
  return new Promise((resolve, reject) => {
    function cleanup() {
      target.removeEventListener("message", onMessage);
      target.removeEventListener("error", onError);
      clearTimeout(timer);
    }
    function onMessage(
      event: MessageEvent<{ request: number; value: T; error?: string }>,
    ) {
      if (event.data.request !== number) return;
      cleanup();
      if (event.data.error) reject(Error(event.data.error));
      else resolve(event.data.value);
    }
    function onError() {
      cleanup();
      reject(
        Error(
          "Could not start the browser project analyzer. Refresh and try again.",
        ),
      );
    }
    const timer = window.setTimeout(() => {
      cleanup();
      reject(
        Error("The browser analyzer did not finish. Try a smaller project."),
      );
    }, 45_000);
    target.addEventListener("message", onMessage);
    target.addEventListener("error", onError);
    target.postMessage({ ...command, request: number });
  });
}

export const importProject = (files: File[]) =>
  send<ImportedProject>({ type: "import", id: crypto.randomUUID(), files });
export const buildPreview = (id: string) =>
  send<ProjectBundle>({ type: "preview", id });
export const forgetProject = (id: string) =>
  send<void>({ type: "forget", id }).catch(() => {});
