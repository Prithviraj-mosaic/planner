import { type CodePlace, type PlanTrace, PRODUCT_NAME } from "@planner/schema";
import { useSyncExternalStore } from "react";

export type CodeEditor = {
  id: string;
  label: string;
  /** What to open, with {path} and {line} in it. */
  link: string;
};

// editor.CHOICE.1
/** The editors whose documentation describes a link to a file and a line. */
export const CODE_EDITORS: readonly [CodeEditor, ...CodeEditor[]] = [
  { id: "vscode", label: "VS Code", link: "vscode://file/{path}:{line}" },
  {
    id: "vscode-insiders",
    label: "VS Code Insiders",
    link: "vscode-insiders://file/{path}:{line}",
  },
];

/** Links that a browser would handle itself, instead of starting an editor. */
const NOT_EDITORS =
  /^(https?|wss?|ftp|file|javascript|vbscript|data|blob|filesystem|about|view-source|mailto):/i;

// editor.CHOICE.2
/** Why a link cannot be used for an editor, or null when it can. */
export function linkProblem(link: string): string | null {
  if (!link.includes("{path}") || !link.includes("{line}")) {
    return "The link needs {path} and {line} in it.";
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) {
    return "The link has to start with the name of the editor, such as cursor://";
  }
  if (NOT_EDITORS.test(link)) {
    return "This link opens a website, a file or a script, and not an editor.";
  }
  return null;
}

/** An editor that is not in the list. Its link says what it is called. */
const otherEditor = (link: string): CodeEditor => ({
  id: "other",
  label: link.slice(0, link.indexOf(":")),
  link,
});

const KEY = `${PRODUCT_NAME}.editor`;
const listeners = new Set<() => void>();
let chosen: CodeEditor | undefined;

/** Reads what was saved: the ID of an editor in the list, or a link. */
export function editorFrom(saved: string | null): CodeEditor {
  const listed = CODE_EDITORS.find(({ id }) => id === saved);
  if (listed) return listed;
  return saved && !linkProblem(saved) ? otherEditor(saved) : CODE_EDITORS[0];
}

function codeEditor(): CodeEditor {
  if (!chosen) {
    try {
      chosen = editorFrom(localStorage.getItem(KEY));
    } catch {
      chosen = CODE_EDITORS[0]; // The browser does not allow storage.
    }
  }
  return chosen;
}

/** Uses an editor from now on, by its ID or by a link that has no problem. */
export function chooseEditor(idOrLink: string) {
  chosen = editorFrom(idOrLink);
  try {
    localStorage.setItem(KEY, idOrLink);
  } catch {
    // The choice still holds until the page is closed.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useCodeEditor = () => useSyncExternalStore(subscribe, codeEditor);

/** The link that opens a place in the code in an editor. */
export function editorLink(
  { link }: CodeEditor,
  folder: string,
  { path, line }: Pick<CodePlace, "path" | "line">,
): string {
  const file = `${folder}/${path}`.replaceAll("\\", "/").replace(/^\//, "");
  const parts = file
    .split("/")
    .map(encodeURIComponent)
    .join("/")
    // The colon after a Windows drive has to stay as it is.
    .replace(/^([a-z])%3A/i, "$1:");
  return link.replace(/\{(path|line)\}/g, (_, name) =>
    name === "path" ? parts : String(line),
  );
}

// editor.OPEN.4
/** The places that name a step, with the code before the tests that prove it. */
export const inOrder = (places: readonly CodePlace[]): CodePlace[] => [
  ...places.filter(({ kind }) => kind === "comment"),
  ...places.filter(({ kind }) => kind === "test"),
];

// editor.OPEN.6
/** Whether the files of the planner are on the computer that shows this page. */
export const isHere = (host = window.location.hostname) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(host);

export const NOT_HERE = `Code opens only on the computer that runs ${PRODUCT_NAME}.`;

export type CodeToOpen =
  { folder: string; place: CodePlace; others: number } | { reason: string };

// editor.OPEN.5
/** Where the code of a step is, or why it cannot be opened. */
export function codeToOpen(stepId: string, trace: PlanTrace): CodeToOpen {
  if (!trace.folder) {
    return {
      reason: `No repository is connected. Run "${PRODUCT_NAME} init" in it to see and open its code.`,
    };
  }
  const [place, ...others] = inOrder(trace.steps[stepId]?.places ?? []);
  if (place) return { folder: trace.folder, place, others: others.length };
  if (trace.problem) return { reason: trace.problem };
  if (trace.revision === null) {
    return {
      reason: "The code of a step can be opened after the plan is approved.",
    };
  }
  return { reason: `No code names ${stepId} yet.` };
}
