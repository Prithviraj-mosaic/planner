import {
  FEATURE_PATTERN,
  type PlanFile,
  type PlanSummary,
  PRODUCT_NAME,
  type ProjectSummary,
} from "@planner/schema";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { ApiError, api } from "../api.ts";
import { Icon } from "../icons.tsx";
import { readFile } from "../planFiles.ts";
import { changesPath, goTo, planPath } from "../route.ts";
import {
  Button,
  Field,
  IconButton,
  inputClass,
  Link,
  withIcon,
} from "../ui.tsx";

type ProjectProps = {
  project: ProjectSummary;
  attempt: (work: () => Promise<unknown>) => Promise<boolean>;
  onProblem: (message: string) => void;
};

// canvas.HOME.1
export function Project({ project, attempt, onProblem }: ProjectProps) {
  const [open, setOpen] = useState<"rename" | "plan" | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function add(file: PlanFile) {
    await attempt(async () => {
      let id: string;
      try {
        ({ id } = await api.importPlan(project.id, file));
      } catch (error) {
        const existing = error instanceof ApiError && error.problem.existing;
        if (!existing) throw error;
        const question = `Replace the draft and comments of "${existing.title}" with "${file.plan.title}"? This cannot be undone. Submitted revisions are kept.`;
        if (!window.confirm(question)) return;
        ({ id } = await api.importPlan(project.id, file, existing.version));
      }
      goTo(planPath(id));
    });
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    if (!chosen) return;
    const result = readFile(await chosen.text());
    input.value = ""; // Lets the same file be chosen again.
    if (result.ok) return add(result.file);
    const [first, ...others] = result.errors;
    const more = others.length > 0 ? ` (and ${others.length} more)` : "";
    const place = first?.path ? `${first.path}: ` : "";
    onProblem(
      `${chosen.name} was not imported. ${place}${first?.message}${more}`,
    );
  }

  // plan.REMOVE.1, icons.HOME.6
  async function remove({ id, title, approved }: PlanSummary) {
    const question = approved
      ? `Archive "${title}"? It leaves this list, and you can restore it later. Its approvals are kept, and files in your repository do not change.`
      : `Delete "${title}" with its draft and comments? This cannot be undone.`;
    if (!window.confirm(question)) return;
    await attempt(() =>
      approved ? api.archivePlan(id, true) : api.deletePlan(id),
    );
  }

  // project.REMOVE.1
  async function removeProject() {
    const { id, name, connected, plans } = project;
    const count = plans.length === 1 ? "1 plan" : `${plans.length} plans`;
    const what = plans.length > 0 ? ` and its ${count}` : "";
    const after = connected
      ? `Files in its repository do not change, but Claude Code cannot edit code there. To bring the project back, run "${PRODUCT_NAME} init" in that repository.`
      : "It cannot be brought back in the app.";
    if (!window.confirm(`Delete "${name}"${what}? ${after}`)) return;
    await attempt(() => api.deleteProject(id));
  }

  const shown = project.plans.filter((plan) => !plan.archived);
  const archived = project.plans.filter((plan) => plan.archived);

  return (
    <section aria-label={project.name} className="space-y-3">
      <div className="flex items-center gap-2 max-md:flex-wrap">
        {/* icons.HOME.2, icons.HOME.7 */}
        <div className="mr-auto flex min-w-0 items-center gap-1 max-md:w-full">
          <h2 className="truncate text-lg font-semibold">{project.name}</h2>
          <IconButton
            icon="pencil"
            label={`Rename project ${project.name}`}
            onClick={() => setOpen(open === "rename" ? null : "rename")}
          />
        </div>
        {/* icons.HOME.1 */}
        <Button className={withIcon} onClick={() => picker.current?.click()}>
          <Icon name="upload" />
          Import
        </Button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          aria-label="Plan file"
          className="hidden"
          onChange={importFile}
        />
        <Button
          className={withIcon}
          onClick={() => setOpen(open === "plan" ? null : "plan")}
        >
          <Icon name="plus" />
          New plan
        </Button>
        <IconButton
          icon="bin"
          label={`Delete project ${project.name}`}
          onClick={removeProject}
        />
      </div>
      {open === "rename" && (
        <Field
          label="Project name"
          value={project.name}
          onCommit={(name) =>
            attempt(() => api.renameProject(project.id, name))
          }
        />
      )}
      {open === "plan" && <NewPlan projectId={project.id} attempt={attempt} />}
      {shown.length === 0 ? (
        <p className="text-sm text-muted">No plans yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {shown.map((plan) => (
            <li key={plan.id} className="flex items-center gap-2 pr-3">
              <Link
                to={planPath(plan.id)}
                className="flex min-w-0 flex-1 items-baseline gap-3 px-4 py-3 hover:bg-hover max-md:flex-col max-md:gap-0.5"
              >
                <span className="font-medium">{plan.title}</span>
                <span className="mr-auto font-mono text-xs text-muted">
                  {plan.feature}
                </span>
              </Link>
              {/* history.OPEN.1 */}
              {plan.revision === null ? (
                <span className="shrink-0 text-sm text-muted">
                  Not submitted yet
                </span>
              ) : (
                <Link
                  to={changesPath(plan.id, {
                    to: String(plan.revision),
                    from: null,
                  })}
                  aria-label={`Revision ${plan.revision} of ${plan.title}: what changed`}
                  title="See what changed"
                  className="shrink-0 py-3 text-sm text-muted underline decoration-dotted underline-offset-4 hover:text-ink"
                >
                  Revision {plan.revision}
                </Link>
              )}
              {/* icons.HOME.5: both are equally wide, so the labels line up. */}
              <IconButton
                icon={plan.approved ? "archive" : "bin"}
                label={`${plan.approved ? "Archive" : "Delete"} ${plan.title}`}
                onClick={() => remove(plan)}
              />
            </li>
          ))}
        </ul>
      )}
      {/* agent.CHAT.2 */}
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">
          Approving in the chat is {project.chatApproval ? "on" : "off"}
        </summary>
        <div className="mt-2 space-y-2 rounded-lg border border-line p-4">
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={project.chatApproval}
              onChange={(event) =>
                attempt(() => api.allowChat(project.id, event.target.checked))
              }
            />
            Let me approve plans in a form in my coding tool
          </label>
          <p className="text-muted">
            Useful when you cannot open this page, such as when you work from
            your phone. The agent cannot fill in the form. But another program
            that runs as you on this computer could pretend to be your coding
            tool and approve a plan. Leave this off if you always approve here.
          </p>
        </div>
      </details>
      {archived.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">
            Archived ({archived.length})
          </summary>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {archived.map((plan) => (
              <li
                key={plan.id}
                className="flex items-center gap-3 py-2 pr-3 pl-4"
              >
                <span>{plan.title}</span>
                <span className="mr-auto font-mono text-xs text-muted">
                  {plan.feature}
                </span>
                <Button
                  aria-label={`Restore ${plan.title}`}
                  className={withIcon}
                  onClick={() => attempt(() => api.archivePlan(plan.id, false))}
                >
                  <Icon name="undo" />
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

type NewPlanProps = {
  projectId: string;
  attempt: ProjectProps["attempt"];
};

function NewPlan({ projectId, attempt }: NewPlanProps) {
  const [title, setTitle] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const suggested = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "");
  const feature = typed ?? suggested;
  const valid = FEATURE_PATTERN.test(feature);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await attempt(async () => {
      const { id } = await api.createPlan(projectId, { feature, title });
      goTo(planPath(id));
    });
  }

  const box = `mt-1 block w-full font-normal ${inputClass}`;
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-line p-4"
    >
      <label className="block text-sm font-medium">
        Title
        <input
          className={box}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="block text-sm font-medium">
        Feature
        <input
          className={`${box} font-mono`}
          value={feature}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <p className="text-sm text-muted">
        {feature && !valid
          ? "Start with a lowercase letter, then use lowercase letters, numbers and hyphens."
          : `Step IDs will start with "${valid ? feature : "feature"}." and this cannot be changed later.`}
      </p>
      <Button type="submit" disabled={!valid || !title.trim()}>
        Create plan
      </Button>
    </form>
  );
}
