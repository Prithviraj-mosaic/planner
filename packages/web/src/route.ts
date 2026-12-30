import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
window.addEventListener("popstate", tell);

function listen(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePath(): string {
  return useSyncExternalStore(listen, () => window.location.pathname);
}

/** With replace, the back button skips the address that was open until now. */
export function goTo(path: string, replace = false) {
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  tell();
}

export const planPath = (id: string) => `/plans/${id}`;

/** The versions named in the address: "draft", or the number of a revision. */
export type Versions = { to: string; from: string | null };

// history.OPEN.2
/** The changes of one version since the one before it, or since another one. */
export function changesPath(id: string, { to, from }: Versions): string {
  const query = new URLSearchParams({ changes: to, ...(from && { from }) });
  return `${planPath(id)}?${query}`;
}

/** Which changes the address asks for, or null when it asks for the plan. */
export function useVersions(): Versions | null {
  const query = new URLSearchParams(
    useSyncExternalStore(listen, () => window.location.search),
  );
  const to = query.get("changes");
  return to === null ? null : { to, from: query.get("from") };
}
