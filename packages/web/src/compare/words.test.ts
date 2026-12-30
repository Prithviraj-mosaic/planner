import { expect, test } from "vitest";
import { compareWords } from "./words.ts";

/** Removed words in [ ], added words in { }. */
const marked = (before: string, after: string) =>
  compareWords(before, after)
    ?.map(({ text, change }) =>
      change === "same"
        ? text
        : change === "removed"
          ? `[${text}]`
          : `{${text}}`,
    )
    .join("") ?? null;

test("history.WORDS.1: only the words that differ are marked, in one text", () => {
  expect(
    marked(
      "A failed message is tried again three times.",
      "A failed message is tried again five times, then dropped.",
    ),
  ).toBe(
    "A failed message is tried again [three ]{five }times{, then dropped}.",
  );
  expect(marked("Send it by email", "Send it now by email")).toBe(
    "Send it {now }by email",
  );
  expect(marked("Größe und Farbe wählen", "Größe und Form wählen")).toBe(
    "Größe und [Farbe ]{Form }wählen",
  );
});

test("history.WORDS.1: without the marks both texts can still be read", () => {
  const before = "It loads the token, signs in and passes messages both ways.";
  const after = "It finds the planner, and passes all messages both ways.";
  const parts = compareWords(before, after) ?? [];
  const without = (change: string) =>
    parts
      .filter((part) => part.change !== change)
      .map(({ text }) => text)
      .join("");
  expect(without("added")).toBe(before);
  expect(without("removed")).toBe(after);
});

test("history.WORDS.2: texts with less than a third in common are not mixed", () => {
  expect(marked("one two three", "one five six")).toBe(
    "one [two three]{five six}",
  );
  expect(marked("one two three four", "one five six seven")).toBeNull();
  expect(marked("Kafka", "Redis")).toBeNull();
  expect(marked("", "Something new")).toBeNull();
  expect(marked("Yes. No.", "One. Two.")).toBeNull();
});

test("history.WORDS.2: a change of only spaces, or a huge text, is shown in full", () => {
  expect(marked("one\ntwo", "one two")).toBeNull();
  const huge = "word ".repeat(3000);
  expect(compareWords(huge, `${huge}more`)).toBeNull();
});
