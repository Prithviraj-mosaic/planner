import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type FocusEvent,
  type ReactNode,
  useId,
} from "react";
import { Icon, type IconName } from "./icons.tsx";
import { goTo } from "./route.ts";
import { type ShortcutId, useKeys } from "./shortcuts/shortcuts.ts";

const BUTTON_LOOKS = {
  normal:
    "border-control bg-surface hover:bg-hover aria-pressed:border-accent aria-pressed:bg-selected",
  /** The one next step. Use it at most once on a screen. */
  main: "border-badge bg-badge text-on-badge",
  quiet: "border-transparent hover:bg-hover disabled:bg-transparent",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: keyof typeof BUTTON_LOOKS;
  /** Shows these keys in the tooltip. useShortcuts makes them work. */
  shortcut?: ShortcutId;
};

/** The standard button used across the app. */
export function Button({
  className = "",
  kind = "normal",
  shortcut,
  ...props
}: ButtonProps) {
  const keys = useKeys(shortcut);
  const name = props["aria-label"] ?? props.children;
  const label = typeof name === "string" ? name : undefined;
  return (
    <button
      type="button"
      title={label && keys ? `${label} (${keys})` : props["aria-label"]}
      className={`rounded-md border px-3 py-1.5 text-sm font-medium disabled:cursor-default disabled:opacity-40 ${BUTTON_LOOKS[kind]} ${className}`}
      {...props}
    />
  );
}

/** For the className of a button that has an icon in front of its text. */
export const withIcon = "flex shrink-0 items-center gap-1.5 whitespace-nowrap";

type IconButtonProps = {
  icon: IconName;
  /** What it does and to what, as nothing else says it. */
  label: string;
  onClick: () => void;
};

// icons.HOME.3, icons.HOME.4
/** A button that shows only an icon. */
export function IconButton({ icon, label, onClick }: IconButtonProps) {
  return (
    <Button
      kind="quiet"
      aria-label={label}
      className="flex size-9 shrink-0 items-center justify-center px-0! hover:border-control"
      onClick={onClick}
    >
      <Icon name={icon} />
    </Button>
  );
}

/** The look of every text box and list. Size and margins are up to the user. */
export const inputClass =
  "rounded-md border border-control bg-surface px-3 py-1.5 text-sm";

const fieldClass = `mt-1 block w-full font-normal ${inputClass}`;

type FieldProps = {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
};

/** A text field that saves when you leave it, so one edit is one undo step. */
export function Field({ label, value, onCommit, multiline }: FieldProps) {
  const id = useId();
  const shared = {
    id,
    className: fieldClass,
    defaultValue: value,
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.target.value !== value) onCommit(event.target.value);
    },
  };
  return (
    <div className="text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea key={value} rows={4} {...shared} />
      ) : (
        <input
          key={value}
          {...shared}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
    </div>
  );
}

type ChoiceProps = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
};

export function Choice({ label, value, options, onChange }: ChoiceProps) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select
        className={fieldClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A link inside the app. The browser's own link features still work. */
export function Link({
  to,
  replace,
  ...props
}: { to: string; replace?: boolean } & Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
>) {
  return (
    <a
      href={to}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        goTo(to, replace);
      }}
      {...props}
    />
  );
}

/** A message that needs attention, with what can be done about it. */
export function Alert({
  message,
  children,
}: {
  message: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="flex items-center gap-3 bg-danger px-4 py-2 text-sm text-on-danger"
    >
      <span className="mr-auto">{message}</span>
      <div className="flex gap-2 text-ink">{children}</div>
    </div>
  );
}
