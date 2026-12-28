import { type ReactNode, useId, useRef } from "react";
import { type ShortcutId, useKeys } from "./shortcuts/shortcuts.ts";
import { Button } from "./ui.tsx";

// canvas.PHONE.1, toolbar.MENU.1
/** Keeps what is used less often out of the top bar. */
export function MoreMenu({ children }: { children: ReactNode }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label="More"
        title="More"
        className="flex size-9 shrink-0 md:order-last items-center justify-center rounded-md hover:bg-hover"
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path
            className="fill-none stroke-current stroke-3"
            strokeLinecap="round"
            d="M5 12h.01M12 12h.01M19 12h.01"
          />
        </svg>
      </button>
      {/* The browser closes it on a tap outside it or on Escape. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the buttons in it are what is used */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button is also a click */}
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="fixed inset-auto top-14 right-4 max-h-[calc(100dvh-4.5rem)] w-64 overflow-y-auto rounded-xl border border-control bg-surface p-1.5 text-ink shadow-lg"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button")) {
            menu.current?.hidePopover();
          }
        }}
      >
        {children}
      </div>
    </>
  );
}

/** Entries that belong together, under a name. */
export function MenuGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-col border-line py-1 not-first:border-t"
    >
      <h2 className="px-3 pt-1.5 pb-1 text-xs text-muted">{label}</h2>
      {children}
    </section>
  );
}

type MenuItemProps = {
  shortcut?: ShortcutId;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

export function MenuItem({ children, ...props }: MenuItemProps) {
  const keys = useKeys(props.shortcut);
  return (
    <Button
      kind="quiet"
      className="flex items-center justify-between py-2! text-left"
      {...props}
    >
      {children}
      {keys && (
        <span aria-hidden="true" className="text-xs text-muted">
          {keys}
        </span>
      )}
    </Button>
  );
}
