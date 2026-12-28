import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

/** Where capitals still help: a group's name in a menu, a one-word tag, a code to copy. */
const MAY_BE_CAPITALS = [
  ".codeInput", // auth
  ".pathRel", // supply chain
  ".level", // sync health
  ".badge", // budgets
  ".navSection", // the menu
  ".group", // the command palette
  ".status",
  ".pos-news-tag",
  ".thesis-status",
  ".type-chip",
];

/** The class of each rule that turns words into capitals. */
function rulesInCapitals(file: string) {
  const open: string[] = [];
  return readFileSync(join(SRC, file), "utf8")
    .split("\n")
    .flatMap((line) => {
      const text = line.trim();
      if (text.startsWith("//")) return [];
      if (text === "text-transform: uppercase;") return [open.at(-1) ?? "?"];
      if (text.startsWith("}")) open.pop();
      if (text.endsWith("{")) open.push(text.slice(0, -1).trim());
      return [];
    })
    .filter((rule) => !MAY_BE_CAPITALS.includes(rule))
    .map((rule) => `${file}: ${rule}`);
}

describe("sentence case", () => {
  it("only menu groups and small tags are in capitals", () => {
    expect(globSync("**/*.scss", { cwd: SRC }).flatMap(rulesInCapitals)).toEqual([]);
    const inline = globSync("**/*.tsx", { cwd: SRC }).filter((file) =>
      readFileSync(join(SRC, file), "utf8").includes('textTransform: "uppercase"')
    );
    expect(inline).toEqual([]);
  });
});
