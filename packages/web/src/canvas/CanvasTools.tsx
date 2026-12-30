import { Icon } from "../icons.tsx";
import { Button } from "../ui.tsx";

type CanvasToolsProps = {
  onAdd: () => void;
  onTidy: () => void;
  /** Undefined when there is nothing to undo or redo. */
  onUndo: (() => void) | undefined;
  onRedo: (() => void) | undefined;
};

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
        <Icon name="plus" />
        <span className="hidden whitespace-nowrap @md:inline">Add node</span>
      </Button>
      <Button
        kind="quiet"
        shortcut="tidy"
        aria-label="Tidy"
        className={iconClass}
        onClick={onTidy}
      >
        <Icon name="tidy" />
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
        <Icon name="undo" />
      </Button>
      <Button
        kind="quiet"
        shortcut="redo"
        aria-label="Redo"
        className={iconClass}
        disabled={!onRedo}
        onClick={onRedo}
      >
        <Icon name="redo" />
      </Button>
    </fieldset>
  );
}
