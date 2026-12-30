import {
  type Change,
  type FieldChange,
  type ItemChange,
  mergePlans,
  type Plan,
} from "@planner/schema";
import { useMemo, useRef, useState } from "react";
import { ChangeLabel } from "../canvas/changes.tsx";
import { PlanCanvas } from "../canvas/PlanCanvas.tsx";
import type { Target } from "../target.ts";
import { Button } from "../ui.tsx";
import {
  changesOf,
  countChanges,
  emptyPlan,
  groupChanges,
  KINDS_OF_CHANGE,
} from "./changeGroups.ts";
import { compareWords } from "./words.ts";

const nothing = () => {};
const keyOf = ({ kind, id }: ItemChange) => `${kind}:${id}`;

type DifferencesProps = {
  /** Null when there was nothing before. */
  before: Plan | null;
  after: Plan;
};

/** Two versions drawn as one, beside the list of what differs. */
export function Differences({ before, after }: DifferencesProps) {
  const changes = useMemo(() => changesOf(before, after), [before, after]);
  const merged = useMemo(
    () => mergePlans(before ?? emptyPlan(after), after),
    [before, after],
  );
  const [selected, setSelected] = useState<Target | null>(null);
  const [focus, setFocus] = useState<Target | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<Change>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const counts = countChanges(changes);
  const groups = groupChanges(
    changes.filter(({ change }) => !hidden.has(change)),
    merged,
  );
  const shown = groups.flatMap((group) => group.changes);
  const place = shown.findIndex((item) => keyOf(item) === current);

  function toggle(change: Change) {
    const next = new Set(hidden);
    if (!next.delete(change)) next.add(change);
    setHidden(next);
  }

  // history.WALK.2
  function show(item: ItemChange) {
    const { kind, id } = item;
    setCurrent(keyOf(item));
    if (kind === "plan" || kind === "decision") {
      setSelected(null); // They are not on the graph.
    } else {
      setSelected({ kind, id });
      setFocus({ kind, id });
    }
    list.current
      ?.querySelector(`[data-change="${CSS.escape(keyOf(item))}"]`)
      ?.scrollIntoView({ block: "start" });
  }

  // history.WALK.1
  /** After the last change comes the first one, and the other way round. */
  function walk(by: 1 | -1) {
    const start = place === -1 && by === -1 ? 0 : place;
    const next = shown[(start + by + shown.length) % shown.length];
    if (next) show(next);
  }

  const total = changes.length === 1 ? "1 change" : `${changes.length} changes`;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 max-md:flex-col">
      <main className="min-h-0 min-w-0 flex-1">
        <PlanCanvas
          plan={merged}
          threads={[]}
          selected={selected}
          onSelect={setSelected}
          focus={focus}
          onMove={nothing}
          onConnect={nothing}
          canConnect={() => false}
          changes={changes}
        />
      </main>
      <aside
        ref={list}
        aria-label="Changes"
        className="w-80 shrink-0 overflow-y-auto border-l border-line px-4 pb-4 lg:w-96 max-md:h-1/2 max-md:w-full max-md:border-t max-md:border-l-0"
      >
        <div className="sticky top-0 z-10 flex items-center gap-2 bg-page py-3">
          <h2 className="font-semibold">{total}</h2>
          {shown.length > 0 && (
            <>
              <span role="status" className="mr-auto text-sm text-muted">
                {place >= 0 && `${place + 1} of ${shown.length}`}
              </span>
              <Button onClick={() => walk(-1)}>Previous</Button>
              <Button onClick={() => walk(1)}>Next</Button>
            </>
          )}
        </div>
        {changes.length === 0 ? (
          <p className="text-sm text-muted">Both versions say the same.</p>
        ) : (
          // history.GROUP.2
          <fieldset
            aria-label="What to show"
            className="mb-4 flex flex-wrap gap-2"
          >
            {KINDS_OF_CHANGE.map((change) => (
              <Button
                key={change}
                aria-pressed={!hidden.has(change)}
                disabled={counts[change] === 0}
                onClick={() => toggle(change)}
              >
                {`${counts[change]} ${change}`}
              </Button>
            ))}
          </fieldset>
        )}
        {changes.length > 0 && shown.length === 0 && (
          <p className="text-sm text-muted">
            All changes are hidden. Press a button above to show them.
          </p>
        )}
        <div className="space-y-6">
          {groups.map(({ id, title, changes: items }) => (
            <section key={id} aria-label={title} className="space-y-3">
              <h3 className="flex items-baseline gap-2 border-b border-line pb-1 text-sm font-semibold">
                <span className="min-w-0 break-words">{title}</span>
                <span className="font-normal text-muted">{items.length}</span>
              </h3>
              <ul className="space-y-3">
                {items.map((item) => (
                  <li
                    key={keyOf(item)}
                    data-change={keyOf(item)}
                    aria-current={keyOf(item) === current ? "true" : undefined}
                    className="scroll-mt-16 space-y-1 break-words rounded-md text-sm outline-offset-4 aria-[current]:outline-2 aria-[current]:outline-accent"
                  >
                    <OneChange item={item} onShow={() => show(item)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>
    </div>
  );
}

const KINDS: Record<ItemChange["kind"], string> = {
  plan: "Plan",
  node: "Node",
  link: "Link",
  step: "Step",
  decision: "Decision",
};

type OneChangeProps = { item: ItemChange; onShow: () => void };

function OneChange({ item, onShow }: OneChangeProps) {
  const { kind, id, change, label, fields } = item;
  const words = fields.some(({ after }) => after === label) ? null : label;
  return (
    <>
      <div className="flex items-center gap-2">
        <ChangeLabel change={change} />
        <span className="text-muted">{KINDS[kind]}</span>
        {kind === "step" && <span className="font-mono text-xs">{id}</span>}
      </div>
      {words &&
        (kind === "plan" || kind === "decision" ? (
          <p>{words}</p>
        ) : (
          <button
            type="button"
            className="text-left underline"
            onClick={onShow}
          >
            {words}
          </button>
        ))}
      {fields.map((field) => (
        <div key={field.name}>
          <span className="block text-xs text-muted">{field.name}</span>
          <FieldText {...field} />
        </div>
      ))}
    </>
  );
}

// history.WORDS.1, history.WORDS.2
function FieldText({ before, after }: FieldChange) {
  const parts = useMemo(() => compareWords(before, after), [before, after]);
  if (!parts) {
    return (
      <>
        <del className="block whitespace-pre-wrap rounded bg-removed px-2 py-1 text-on-removed">
          {before || "Empty"}
        </del>
        <ins className="mt-1 block whitespace-pre-wrap rounded bg-added px-2 py-1 text-on-added no-underline">
          {after || "Empty"}
        </ins>
      </>
    );
  }
  let start = 0;
  return (
    <p className="whitespace-pre-wrap">
      {parts.map(({ text, change }) => {
        const key = start;
        start += text.length;
        if (change === "same") return <span key={key}>{text}</span>;
        return change === "removed" ? (
          <del key={key} className="rounded bg-removed text-on-removed">
            {text}
          </del>
        ) : (
          <ins key={key} className="rounded bg-added text-on-added">
            {text}
          </ins>
        );
      })}
    </p>
  );
}
