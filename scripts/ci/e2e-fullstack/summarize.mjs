#!/usr/bin/env node
// Writes the job summary: Playwright pass/fail/skip counts and per-test results, the migration
// outcome and the edge-function boot probe. Works when Playwright never ran (no JSON report).
// Usage: node summarize.mjs <artifacts-dir>   (appends to $GITHUB_STEP_SUMMARY, else prints)
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "e2e-artifacts";
const out = [];
const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : null);

out.push("## Linux full-stack site e2e", "");

const reportText = read("playwright-results.json");
if (reportText) {
  const report = JSON.parse(reportText);
  const rows = [];
  const walk = (suite, trail) => {
    const here = suite.title && !suite.file ? [...trail, suite.title] : trail;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const last = test.results?.at(-1);
        const fixme = (test.annotations ?? []).some((a) => a.type === "fixme");
        let status = test.status; // expected | unexpected | flaky | skipped
        if (status === "expected") status = "passed";
        else if (status === "unexpected") status = "FAILED";
        else if (status === "skipped") status = fixme ? "fixme" : "skipped";
        const note = (test.annotations ?? []).map((a) => a.description).filter(Boolean).join("; ");
        rows.push({ file: suite.file ?? spec.file, title: [...here, spec.title].join(" > "), status, ms: last?.duration ?? 0, note });
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  const count = (s) => rows.filter((r) => r.status === s).length;
  const stats = report.stats ?? {};
  out.push(
    `**Playwright:** ${count("passed")} passed, ${count("FAILED")} failed, ${count("flaky")} flaky, ` +
      `${count("skipped")} skipped, ${count("fixme")} fixme (of ${rows.length}). Duration ${Math.round((stats.duration ?? 0) / 1000)} s.`,
    "",
    "| Test | Result | Seconds | Note |",
    "| --- | --- | ---: | --- |",
  );
  for (const r of rows) {
    out.push(`| ${r.file}: ${r.title.replaceAll("|", "/")} | ${r.status} | ${(r.ms / 1000).toFixed(1)} | ${r.note.replaceAll("|", "/").slice(0, 200)} |`);
  }
} else {
  out.push("**Playwright did not produce a report** (the job stopped before the tests ran). See the step logs and the supabase logs artifact.");
}
out.push("");

const probe = read("functions-probe.md");
out.push("### Edge functions", "", probe ?? "_No probe result (functions were not served)._", "");
const migrations = read("migrations-summary.md");
out.push("### Migrations", "", migrations ?? "_Migrations were not applied._", "");
const failing = read("migrations-failing.txt");
if (failing?.trim()) out.push("Failing files:", "", "```", failing.trim(), "```", "");

const text = out.join("\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
else console.log(text);
