export type Part = { text: string; change: "same" | "removed" | "added" };

/** Each word or sign, with the space after it. */
const split = (text: string) =>
  text.match(/[\p{L}\p{N}_]+\s*|[^\s\p{L}\p{N}_]\s*|\s+/gu) ?? [];

const isWord = (piece: string) => /[\p{L}\p{N}]/u.test(piece);

/** Keeps the time and memory for very long texts within limits. */
const MOST_PAIRS = 4_000_000;

// history.WORDS.1, history.WORDS.2
/**
 * Both texts as one, with the words that differ marked. Null when they have too
 * little in common to be read as one, or when no word differs.
 */
export function compareWords(before: string, after: string): Part[] | null {
  const old = split(before);
  const now = split(after);
  if (old.length * now.length > MOST_PAIRS) return null;
  const a = old.map((piece) => piece.trim());
  const b = now.map((piece) => piece.trim());

  // The length of the longest common row of words from each place onwards.
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number) => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] =
        a[i] === b[j]
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  const parts: Part[] = [];
  const add = (change: Part["change"], text = "") => {
    const last = parts.at(-1);
    if (last?.change === change) last.text += text;
    else parts.push({ text, change });
  };
  let i = 0;
  let j = 0;
  let same = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (isWord(b[j] ?? "")) same++;
      add("same", now[j]);
      i++;
      j++;
    } else if (
      i < a.length &&
      (j === b.length || at(i + 1, j) >= at(i, j + 1))
    ) {
      add("removed", old[i++]);
    } else {
      add("added", now[j++]);
    }
  }
  const words = Math.max(a.filter(isWord).length, b.filter(isWord).length);
  if (same * 3 < words || same === 0) return null;
  return parts.some(({ change }) => change !== "same") ? parts : null;
}
