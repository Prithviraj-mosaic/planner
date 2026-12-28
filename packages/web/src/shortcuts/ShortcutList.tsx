import { useEffect, useRef } from "react";
import { Button } from "../ui.tsx";
import {
  SHORTCUT_IDS,
  SHORTCUTS,
  setLettersOn,
  shown,
  useLettersOn,
} from "./shortcuts.ts";

const GROUPS = ["Review", "Canvas", "View"] as const;

const keyClass =
  "rounded border border-control bg-page px-1.5 py-0.5 font-sans text-xs";

// toolbar.KEYS.6
/** Every shortcut, with a way to turn off the ones that are a single key. */
export function ShortcutList({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lettersOn = useLettersOn();
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="shortcuts-title"
      className="m-auto w-96 max-w-[calc(100vw-2rem)] space-y-4 rounded-lg border border-control bg-surface p-5 text-sm text-ink shadow-lg backdrop:bg-page/70"
    >
      <h2 id="shortcuts-title" className="text-base font-semibold">
        Keyboard shortcuts
      </h2>
      {GROUPS.map((group) => (
        <section key={group} aria-label={group}>
          <h3 className="mb-1 text-xs text-muted">{group}</h3>
          <dl className="space-y-1">
            {SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === group).map(
              (id) => {
                const { label, keys } = SHORTCUTS[id];
                const isOff = !lettersOn && !keys[0].startsWith("Mod");
                return (
                  <div key={id} className="flex items-center gap-1">
                    <dt className={`mr-auto ${isOff ? "text-muted" : ""}`}>
                      {label}
                    </dt>
                    {keys.map((one) => (
                      <dd key={one}>
                        <kbd className={keyClass}>
                          {isOff ? "Off" : shown(one)}
                        </kbd>
                      </dd>
                    ))}
                  </div>
                );
              },
            )}
          </dl>
        </section>
      ))}
      <label className="flex items-start gap-2 border-t border-line pt-4">
        <input
          type="checkbox"
          className="mt-1"
          checked={lettersOn}
          onChange={(event) => setLettersOn(event.target.checked)}
        />
        Use shortcuts that need no Ctrl or Cmd
      </label>
      <Button onClick={() => dialog.current?.close()}>Close</Button>
    </dialog>
  );
}
