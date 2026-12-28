import { type KeyboardEvent, type ReactNode, useId, useRef } from "react";
import { useKeys } from "./shortcuts/shortcuts.ts";

export type SideTab = "details" | "glossary";

type SideTabsProps = {
  tab: SideTab;
  onChange: (tab: SideTab) => void;
  /** How many words wait for a person to accept them. */
  suggested: number;
  details: ReactNode;
  glossary: ReactNode;
};

// toolbar.TABS.1
/** The right panel. The hidden tab stays, so nothing typed in it is lost. */
export function SideTabs({
  tab,
  onChange,
  suggested,
  details,
  glossary,
}: SideTabsProps) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const keys = { details: useKeys("details"), glossary: useKeys("glossary") };
  const other = tab === "details" ? "glossary" : "details";

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    onChange(other);
    list.current?.querySelector<HTMLElement>(`[data-tab=${other}]`)?.focus();
  }

  const button = (name: SideTab, label: string, count = 0) => (
    <button
      type="button"
      role="tab"
      id={`${id}-${name}`}
      data-tab={name}
      aria-selected={tab === name}
      aria-controls={`${id}-${name}-panel`}
      aria-label={count > 0 ? `${label}, ${count} suggested` : label}
      title={keys[name] ? `${label} (${keys[name]})` : label}
      tabIndex={tab === name ? 0 : -1}
      className="flex items-center gap-1.5 border-b-2 border-transparent py-2.5 text-sm text-muted hover:text-ink aria-selected:border-accent aria-selected:font-semibold aria-selected:text-ink"
      onClick={() => onChange(name)}
    >
      {label}
      {/* toolbar.TABS.2 */}
      {count > 0 && (
        <span className="rounded-full bg-badge px-1.5 text-xs font-medium text-on-badge">
          {count}
        </span>
      )}
    </button>
  );
  const panel = (name: SideTab, children: ReactNode) => (
    <div
      role="tabpanel"
      id={`${id}-${name}-panel`}
      aria-labelledby={`${id}-${name}`}
      className={tab === name ? "flex min-h-0 flex-1" : "hidden"}
    >
      {children}
    </div>
  );

  return (
    <div className="flex w-80 min-w-0 shrink-0 flex-col border-l border-line phone:shrink">
      <div
        ref={list}
        role="tablist"
        aria-label="Side panel"
        className="flex shrink-0 gap-5 border-b border-line px-4"
        onKeyDown={onKeyDown}
      >
        {button("details", "Details")}
        {button("glossary", "Glossary", suggested)}
      </div>
      {panel("details", details)}
      {panel("glossary", glossary)}
    </div>
  );
}
