import { useId, useState } from "react";
import { inputClass } from "../ui.tsx";
import {
  CODE_EDITORS,
  chooseEditor,
  linkProblem,
  useCodeEditor,
} from "./codeEditor.ts";

const OTHER = "other";

// editor.CHOICE.1, editor.CHOICE.2
/** Chooses the program that opens code. The browser cannot find out which. */
export function EditorPicker() {
  const editor = useCodeEditor();
  const [choice, setChoice] = useState(editor.id);
  const [problem, setProblem] = useState<string | null>(null);
  const help = useId();

  /** Keeps a link when it can be used. Until then the last editor stays. */
  function keep(link: string) {
    const found = linkProblem(link);
    setProblem(found);
    if (!found) chooseEditor(link);
  }

  return (
    <div className="space-y-2">
      <select
        aria-label="Code editor"
        className={`w-full ${inputClass}`}
        value={choice}
        onChange={(event) => {
          const next = event.target.value;
          setChoice(next);
          setProblem(null);
          if (next !== OTHER) chooseEditor(next);
        }}
      >
        {CODE_EDITORS.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
        <option value={OTHER}>Another editor</option>
      </select>
      {choice === OTHER && (
        <>
          <input
            aria-label="Link that opens your editor"
            aria-describedby={help}
            aria-invalid={problem !== null}
            className={`w-full ${inputClass}`}
            placeholder="cursor://file/{path}:{line}"
            defaultValue={editor.id === OTHER ? editor.link : ""}
            spellCheck={false}
            onBlur={(event) => {
              const link = event.target.value.trim();
              if (link) keep(link);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") keep(event.currentTarget.value.trim());
            }}
          />
          <p id={help} className="px-1 text-xs text-muted">
            {problem ??
              (editor.id === OTHER
                ? `Code opens in ${editor.label}.`
                : `Look up the link in the help of your editor. Until you add it, code opens in ${editor.label}.`)}
          </p>
        </>
      )}
    </div>
  );
}
