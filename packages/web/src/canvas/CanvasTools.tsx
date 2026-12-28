import type { ReactNode } from "react";
import { Button } from "../ui.tsx";

type CanvasToolsProps = {
  onAdd: () => void;
  onTidy: () => void;
  /** Undefined when there is nothing to undo or redo. */
  onUndo: (() => void) | undefined;
  onRedo: (() => void) | undefined;
};

const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    className="size-5 shrink-0 fill-none stroke-current stroke-2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const iconClass = "flex size-9 items-center justify-center px-0!";

// toolbar.TOOLS.1, toolbar.TOOLS.2
/** What changes the drawing, at the bottom of the canvas. */
export function CanvasTools({
  onAdd,
  onTidy,
  onUndo,
  onRedo,
}: CanvasToolsProps) {
  return (
    // On a narrow canvas it sits above the zoom buttons, which are on the left.
    <fieldset
      aria-label="Canvas tools"
      className="absolute bottom-32 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-control bg-surface p-1 shadow-lg @md:bottom-4"
    >
      <Button
        kind="quiet"
        shortcut="addNode"
        aria-label="Add node"
        className="flex h-9 items-center gap-1.5 px-2!"
        onClick={onAdd}
      >
        <Icon>
          <path d="M12 5v14M5 12h14" />
        </Icon>
        <span className="hidden whitespace-nowrap @md:inline">Add node</span>
      </Button>
      <Button
        kind="quiet"
        shortcut="tidy"
        aria-label="Tidy"
        className={iconClass}
        onClick={onTidy}
      >
        <Icon>
          <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
        </Icon>
      </Button>
      <span className="mx-1 h-6 border-l border-line" />
      <Button
        kind="quiet"
        shortcut="undo"
        aria-label="Undo"
        className={iconClass}
        disabled={!onUndo}
        onClick={onUndo}
      >
        <Icon>
          <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
        </Icon>
      </Button>
      <Button
        kind="quiet"
        shortcut="redo"
        aria-label="Redo"
        className={iconClass}
        disabled={!onRedo}
        onClick={onRedo}
      >
        <Icon>
          <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
        </Icon>
      </Button>
    </fieldset>
  );
}
