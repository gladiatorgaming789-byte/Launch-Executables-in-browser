import { readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

check(/<!doctype html>/i.test(html), "Missing HTML5 doctype.");
check(/<html\b/i.test(html) && /<\/html\s*>/i.test(html), "Missing html root element.");
check(/<head\b/i.test(html) && /<\/head\s*>/i.test(html), "Missing head element.");
check(/<body\b/i.test(html) && /<\/body\s*>/i.test(html), "Missing body element.");

const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
check(scriptTags.length > 0, "No inline application script was found.");
for (const [index, match] of scriptTags.entries()) {
  check(!/\bsrc\s*=/i.test(match[1]), `Script ${index + 1} loads an external file.`);
}

// The app must continue to work when index.html is opened directly from disk.
const externalAssets = [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)]
  .map((match) => match[1])
  .filter((value) => /^(?:https?:)?\/\//i.test(value));
check(externalAssets.length === 0,
  `Found external src/href dependencies: ${externalAssets.join(", ")}`);

for (const [index, match] of scriptTags.entries()) {
  const source = match[2].trim();
  if (!source) continue;
  const tempFile = join(tmpdir(), `launchbox-inline-${process.pid}-${index}.js`);
  try {
    await writeFile(tempFile, source, "utf8");
    const result = spawnSync(process.execPath, ["--check", tempFile], { encoding: "utf8" });
    if (result.status !== 0) {
      failures.push(`Inline JavaScript block ${index + 1} has a syntax error:\n${result.stderr || result.stdout}`);
    }
  } finally {
    await rm(tempFile, { force: true });
  }
}

if (failures.length) {
  console.error("Validation failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Validation passed: HTML shell, ${scriptTags.length} inline script block(s), JavaScript syntax, and no external asset references.`);
}
