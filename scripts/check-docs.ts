// Fails when a pull request changes a feature's code but not its guide.
// Usage: BASE_SHA=<commit> PR_BODY=<text> npm run docs:check
import { execFileSync } from "node:child_process";

import { skipReason, staleGuides } from "../src/lib/docs/check";
import { getDocs } from "../src/lib/docs/content";

const base = process.env.BASE_SHA || "origin/main";
const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", `${base}...HEAD`], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);

const stale = staleGuides(getDocs(), changed);

if (stale.length === 0) {
  console.log("Docs check passed.");
} else {
  const reason = skipReason(process.env.PR_BODY ?? "");
  for (const { slug, files } of stale) {
    console.log(`\ndocs/guide/${slug}.md was not updated, but these changed:`);
    for (const file of files) console.log(`  ${file}`);
  }
  if (reason) {
    console.log(`\nAllowed by the pull request description: "${reason}"`);
  } else {
    console.log(
      '\nUpdate the guide, or add a line to the pull request description: "Docs: not needed, <why>".'
    );
    process.exitCode = 1;
  }
}
