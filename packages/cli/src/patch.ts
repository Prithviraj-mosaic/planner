const FILE = /^\*\*\* (?:Add File|Update File|Delete File|Move to): *(.*)$/;
const OTHER =
  /^\*\*\* (?:Begin Patch|End Patch|End of File|Environment ID:.*)$/;

// agent.GUARD.2, agent.CODEX.2
/**
 * Every file that a patch adds, changes, deletes or moves, with both names of a
 * moved one. Codex and OpenCode write patches in the same form. Null means that
 * the patch cannot be read, so nobody can say which files it changes.
 */
export function filesInPatch(patch: string): string[] | null {
  const lines = patch.split(/\r?\n/);
  const has = (marker: string) => lines.some((line) => line.trim() === marker);
  if (!has("*** Begin Patch") || !has("*** End Patch")) return null;
  const files: string[] = [];
  for (const line of lines) {
    // Both tools also accept a marker with spaces in front of it.
    const file = line.trim().match(FILE)?.[1];
    if (file) files.push(file);
    // An instruction that is not known here could change any file.
    else if (line.startsWith("*** ") && !OTHER.test(line.trim())) return null;
  }
  return files.length > 0 ? files : null;
}
