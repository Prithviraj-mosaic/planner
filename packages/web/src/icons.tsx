import type { ReactNode } from "react";

/** Drawn on a 24px grid. */
const ICONS = {
  archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
  back: "M19 12H5M11 6l-6 6 6 6",
  bin: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  down: "m6 9 6 6 6-6",
  hideLeft: "m11 7-5 5 5 5M18 7l-5 5 5 5",
  hideRight: "m13 7 5 5-5 5M6 7l5 5-5 5",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  pencil: "m4 20 1-5L16 4l4 4L9 19zM13 7l4 4",
  plus: "M12 5v14M5 12h14",
  redo: "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
  tidy: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  undo: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  upload: "M12 16V4M7 9l5-5 5 5M4 15v5h16v-5",
};

export type IconName = keyof typeof ICONS;

type DrawingProps = { children: ReactNode; className?: string };

// icons.SET.1
/** The one look of every icon. It takes the color of the text around it. */
export function Drawing({ children, className = "" }: DrawingProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`size-5 shrink-0 fill-none stroke-current stroke-2 ${className}`}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

type IconProps = { name: IconName; className?: string };

/** Only a picture: the button or link around it needs a name. */
export function Icon({ name, className = "" }: IconProps) {
  return (
    <Drawing className={className}>
      <path d={ICONS[name]} />
    </Drawing>
  );
}
