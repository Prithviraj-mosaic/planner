import { PRODUCT_NAME } from "@planner/schema";
import { useEffect, useRef, useSyncExternalStore } from "react";

type Shortcut = {
  label: string;
  group: "Review" | "Canvas" | "View";
  /** "Mod" is Cmd on a Mac and Ctrl everywhere else. */
  keys: readonly string[];
};

// toolbar.KEYS.1, toolbar.KEYS.2, toolbar.KEYS.3
/** Every shortcut. Buttons, tooltips and the list of keys all read from it. */
export const SHORTCUTS = {
  approve: { group: "Review", label: "Approve", keys: ["Shift+A"] },
  request: { group: "Review", label: "Request changes", keys: ["R"] },
  submit: { group: "Review", label: "Submit", keys: ["Shift+S"] },
  addNode: { group: "Canvas", label: "Add node", keys: ["N"] },
  tidy: { group: "Canvas", label: "Tidy", keys: ["T"] },
  undo: { group: "Canvas", label: "Undo", keys: ["Mod+Z"] },
  redo: { group: "Canvas", label: "Redo", keys: ["Mod+Y", "Mod+Shift+Z"] },
  details: { group: "View", label: "Details", keys: ["D"] },
  glossary: { group: "View", label: "Glossary", keys: ["G"] },
  // editor.OPEN.3
  openCode: { group: "View", label: "Open the step's code", keys: ["O"] },
  text: { group: "View", label: "Show text or graph", keys: ["V"] },
  compare: { group: "View", label: "Compare", keys: ["C"] },
  export: { group: "View", label: "Export", keys: ["E"] },
  list: { group: "View", label: "Keyboard shortcuts", keys: ["?"] },
} as const satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

type KeyPress = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

// toolbar.KEYS.5
/** The shortcut for a key press. Other combinations stay with the browser. */
export function shortcutFor(
  press: KeyPress,
  lettersOn: boolean,
): ShortcutId | null {
  const { key, altKey } = press;
  const mod = press.ctrlKey || press.metaKey;
  if (altKey || (!mod && !lettersOn)) return null;
  // Some keyboards need Shift for a question mark and others do not.
  const shift = press.shiftKey && key !== "?";
  const pressed = [mod && "mod", shift && "shift", key.toLowerCase()]
    .filter(Boolean)
    .join("+");
  const isIt = (id: ShortcutId) =>
    SHORTCUTS[id].keys.some((keys) => keys.toLowerCase() === pressed);
  return SHORTCUT_IDS.find(isIt) ?? null;
}

// toolbar.KEYS.7
const STORED = `${PRODUCT_NAME}.shortcuts`;
const listeners = new Set<() => void>();
let on: boolean | undefined;

function lettersOn(): boolean {
  if (on === undefined) {
    try {
      on = localStorage.getItem(STORED) !== "off";
    } catch {
      on = true; // The browser does not allow storage.
    }
  }
  return on;
}

/** Turns the shortcuts without Ctrl or Cmd on or off in this browser. */
export function setLettersOn(next: boolean) {
  on = next;
  try {
    localStorage.setItem(STORED, next ? "on" : "off");
  } catch {
    // It still works, but is not remembered.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useLettersOn = () => useSyncExternalStore(subscribe, lettersOn);

/** How keys are written on this device, such as "Ctrl+Z". */
export function shown(keys: string): string {
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  return keys.replace("Mod", isMac ? "Cmd" : "Ctrl");
}

// toolbar.KEYS.6
/** The keys to show for a shortcut, or null while it is turned off. */
export function useKeys(id: ShortcutId | undefined): string | null {
  const letters = useLettersOn();
  if (!id) return null;
  const [first] = SHORTCUTS[id].keys;
  return letters || first.startsWith("Mod") ? shown(first) : null;
}

/** Whether a key press belongs to something else on the page. */
function isBusy(target: EventTarget | null): boolean {
  const typing =
    target instanceof Element &&
    target.closest("input, textarea, select, [contenteditable]");
  return Boolean(
    typing || document.querySelector(":popover-open, dialog[open]"),
  );
}

export type ShortcutActions = Partial<
  Record<ShortcutId, (() => void) | false | undefined>
>;

/** Runs the action of a shortcut. One without an action does nothing. */
export function useShortcuts(actions: ShortcutActions) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isBusy(event.target)) return;
      const id = shortcutFor(event, lettersOn());
      const action = id && latest.current[id];
      if (!action) return;
      event.preventDefault();
      // Holding Ctrl+Z goes on undoing. Holding a letter does nothing more.
      if (event.repeat && !(event.ctrlKey || event.metaKey)) return;
      action();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
