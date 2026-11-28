import { readFileSync } from 'node:fs';
import type { TestRun } from '../schema.ts';
import { isPlaywrightJson, parsePlaywrightJson } from './playwright.ts';
import { isJunitXml, parseJunitXml } from './junit.ts';

/** Pick the adapter from file content, so users only point us at a report path. */
export function loadReport(path: string): TestRun {
  const text = readFileSync(path, 'utf8');
  if (isPlaywrightJson(text)) return parsePlaywrightJson(text);
  if (isJunitXml(text)) return parseJunitXml(text);
  throw new Error(`${path}: not a Playwright JSON report or JUnit XML file`);
}

/** Merge several reports (e.g. sharded runs). */
export function loadReports(paths: string[]): TestRun {
  const runs = paths.map(loadReport);
  const first = runs[0];
  if (!first) throw new Error('No report files given');
  return runs.slice(1).reduce<TestRun>(
    (acc, r) => ({
      source: acc.source,
      totals: {
        total: acc.totals.total + r.totals.total,
        passed: acc.totals.passed + r.totals.passed,
        failed: acc.totals.failed + r.totals.failed,
        flaky: acc.totals.flaky + r.totals.flaky,
        skipped: acc.totals.skipped + r.totals.skipped,
      },
      failures: [...acc.failures, ...r.failures],
    }),
    first,
  );
}

export { parsePlaywrightJson, parseJunitXml };
