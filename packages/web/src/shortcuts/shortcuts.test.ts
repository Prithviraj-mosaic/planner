import { expect, test } from "vitest";
import { SHORTCUT_IDS, SHORTCUTS, shortcutFor } from "./shortcuts.ts";

const press = (keys: string, letters = true) => {
  const parts = keys.split("+");
  return shortcutFor(
    {
      key: parts.at(-1) ?? "",
      ctrlKey: parts.includes("Ctrl"),
      metaKey: parts.includes("Cmd"),
      shiftKey: parts.includes("Shift"),
      altKey: parts.includes("Alt"),
    },
    letters,
  );
};

test("toolbar.KEYS.2: undo and redo work with Ctrl and with Cmd", () => {
  expect(press("Ctrl+z")).toBe("undo");
  expect(press("Cmd+z")).toBe("undo");
  expect(press("Ctrl+y")).toBe("redo");
  expect(press("Cmd+Shift+Z")).toBe("redo");
});

test("toolbar.KEYS.5: other key combinations are left to the browser", () => {
  for (const keys of ["Ctrl+n", "Ctrl+t", "Cmd+r", "Ctrl+Shift+A", "Ctrl+c"]) {
    expect(press(keys)).toBeNull();
  }
  expect(press("Alt+d")).toBeNull();
});

test("toolbar.KEYS.1: approving and submitting need Shift, also with caps lock", () => {
  expect(press("a")).toBeNull();
  expect(press("s")).toBeNull();
  expect(press("A")).toBeNull();
  expect(press("Shift+A")).toBe("approve");
  expect(press("Shift+a")).toBe("approve");
});

test("toolbar.KEYS.7: only undo and redo are left when the letters are off", () => {
  expect(press("n", false)).toBeNull();
  expect(press("Shift+?", false)).toBeNull();
  expect(press("Ctrl+z", false)).toBe("undo");
});

test("editor.OPEN.3: O opens code, unless single keys are turned off", () => {
  expect(press("o")).toBe("openCode");
  expect(press("o", false)).toBeNull();
  expect(press("Ctrl+o")).toBeNull();
});

test("toolbar.KEYS.6: no two shortcuts share a key", () => {
  const keys = SHORTCUT_IDS.flatMap((id) => [...SHORTCUTS[id].keys]);
  expect(new Set(keys).size).toBe(keys.length);
  expect(press("Shift+?")).toBe("list");
  expect(press("?")).toBe("list");
});
