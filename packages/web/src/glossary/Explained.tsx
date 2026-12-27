import type { GlossaryTerm } from "@planner/schema";
import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { matcher, type Piece } from "./match.ts";

type Open = (term: GlossaryTerm) => void;

const Glossary = createContext<(text: string) => Piece[]>((text) => [{ text }]);
const OpenTerm = createContext<Open | undefined>(undefined);

export function GlossaryProvider({
  terms,
  onOpen,
  children,
}: {
  terms: GlossaryTerm[];
  /** Shows the whole entry. Without it, terms only have a preview. */
  onOpen?: Open;
  children: ReactNode;
}) {
  const split = useMemo(() => matcher(terms), [terms]);
  return (
    <Glossary value={split}>
      <OpenTerm value={onOpen}>{children}</OpenTerm>
    </Glossary>
  );
}

// glossary.VIEW.1
/** Text in which each glossary term can show its meaning. */
export function Explained({ text }: { text: string }) {
  const pieces = useContext(Glossary)(text);
  return pieces.map((piece, index) =>
    piece.term ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no other identity
      <Term key={index} text={piece.text} term={piece.term} />
    ) : (
      piece.text
    ),
  );
}

const WIDTH = 320;
/** Between the word and its card. The arrow fills it. */
const GAP = 10;
const EDGE = 8;
/** As tall as a card gets. */
const HEIGHT = 280;
/** So that cards do not flash while the pointer passes over the words. */
const OPEN_AFTER = 300;
/** Long enough to move the pointer from the word onto its card. */
const CLOSE_AFTER = 300;

// glossary.VIEW.2
/** A term that looks like a link, with a preview of its meaning. */
function Term({ text, term }: { text: string; term: GlossaryTerm }) {
  const id = useId();
  const open = useContext(OpenTerm);
  const word = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);

  const show = () => {
    clearTimeout(timer.current);
    setAt(word.current?.getBoundingClientRect() ?? null);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setAt(null);
  };
  const stay = () => clearTimeout(timer.current);
  const enter = () => {
    stay();
    timer.current = setTimeout(show, OPEN_AFTER);
  };
  const leave = () => {
    stay();
    timer.current = setTimeout(() => {
      // Someone who uses the keyboard still needs it.
      if (!word.current?.matches(":focus-visible")) setAt(null);
    }, CLOSE_AFTER);
  };
  const openTerm = () => {
    hide();
    open?.(term);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPress = ({ target }: PointerEvent) => {
      const inside = [word.current, card.current].some((element) =>
        element?.contains(target as Node),
      );
      if (!inside) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("wheel", close, { passive: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("wheel", close);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  return (
    <>
      <button
        ref={word}
        type="button"
        aria-describedby={at ? id : undefined}
        className="nodrag nopan relative z-10 text-left text-link underline-offset-2 hover:underline focus-visible:underline [[data-theme=contrast]_&]:underline"
        onFocus={() => {
          if (word.current?.matches(":focus-visible")) show();
        }}
        onBlur={hide}
        onPointerDown={(event) => {
          touched.current = event.pointerType !== "mouse";
        }}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onClick={(event) => {
          event.stopPropagation();
          // A finger cannot hover, so the first tap shows the card instead.
          const firstTap = touched.current && event.detail > 0 && !at;
          if (firstTap || !open) show();
          else openTerm();
        }}
      >
        {text}
      </button>
      {at &&
        createPortal(
          // biome-ignore lint/a11y/useKeyWithClickEvents: Enter on the word does the same
          <div
            ref={card}
            id={id}
            role="tooltip"
            className={`fixed z-50 rounded-sm bg-surface text-sm text-ink shadow-[0_0_0_1px_var(--line),0_12px_36px_-6px_rgb(0_0_0/0.4)] transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none [[data-theme=contrast]_&]:border [[data-theme=contrast]_&]:border-control ${open ? "cursor-pointer" : ""}`}
            style={place(at).card}
            onMouseEnter={stay}
            onMouseLeave={leave}
            // Keeps the focus on the word, so a press does not close the card.
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              if (open) openTerm();
            }}
          >
            <span
              style={{ left: place(at).arrow }}
              className={`absolute size-3 rotate-45 bg-surface ${
                goesAbove(at)
                  ? "-bottom-1.5 border-r border-b border-line"
                  : "-top-1.5 border-t border-l border-line"
              }`}
            />
            <span className="relative block px-5 pt-4 pb-3">
              <span
                ref={(element) => {
                  if (!element) return;
                  const long = element.scrollHeight > element.clientHeight;
                  element.toggleAttribute("data-long", long);
                }}
                className="block max-h-48 overflow-hidden leading-6 whitespace-pre-wrap data-long:mask-b-from-80%"
              >
                <span className="font-semibold">{term.term}</span>
                {"\n"}
                {term.meaning}
              </span>
              {open && (
                <span className="mt-2 block text-xs text-link">
                  Open in glossary
                </span>
              )}
            </span>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Below the word, unless there is only enough room above it. */
function goesAbove(word: DOMRect): boolean {
  const below = window.innerHeight - word.bottom;
  return below < HEIGHT && word.top > below;
}

function place(word: DOMRect): { card: CSSProperties; arrow: number } {
  const middle = word.left + word.width / 2;
  const width = Math.min(WIDTH, window.innerWidth - 2 * EDGE);
  const left = Math.max(
    EDGE,
    Math.min(middle - 40, window.innerWidth - width - EDGE),
  );
  const arrow = Math.max(8, Math.min(middle - left - 6, width - 20));
  const side = goesAbove(word)
    ? { bottom: window.innerHeight - word.top + GAP }
    : { top: word.bottom + GAP };
  return { card: { width, left, ...side }, arrow };
}
