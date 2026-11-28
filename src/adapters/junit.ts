import { XMLParser } from 'fast-xml-parser';
import type { Attempt, ErrorInfo, TestFailure, TestRun } from '../schema.ts';
import { stripAnsi } from '../util.ts';

/**
 * JUnit XML: the universal fallback (Playwright, Cypress, Jest, pytest, TestNG, Surefire...).
 * Handles Surefire rerun elements (flakyFailure / rerunFailure) and repeated
 * <testcase> entries for the same test (what most rerun plugins emit).
 */

type Node = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  isArray: (name) =>
    ['testsuite', 'testcase', 'failure', 'error', 'flakyFailure', 'flakyError', 'rerunFailure', 'rerunError'].includes(name),
});

function text(n: unknown): string {
  if (n == null) return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  const t = (n as Node)['#text'];
  return t == null ? '' : String(t);
}

function errorFrom(n: Node): ErrorInfo {
  const msg = stripAnsi(String(n['@message'] ?? '')).trim();
  const body = stripAnsi(text(n)).trim();
  const type = n['@type'] ? String(n['@type']) : '';
  const message = msg || body.split('\n')[0] || type || 'Failure';
  return { message: type && !message.includes(type) ? `${type}: ${message}` : message, stack: body || undefined };
}

function collectSuites(node: Node | undefined, out: Node[]) {
  if (!node) return;
  for (const s of (node.testsuite as Node[] | undefined) ?? []) {
    out.push(s);
    collectSuites(s, out); // nested suites (some reporters nest)
  }
}

interface Case {
  key: string;
  name: string;
  classname: string;
  file?: string;
  suite: string;
  attempts: Attempt[];
  stdout?: string;
  stderr?: string;
  skipped: boolean;
}

export function isJunitXml(text: string): boolean {
  return /<testsuites?[\s>]/.test(text.slice(0, 2000));
}

export function parseJunitXml(xml: string): TestRun {
  const doc = parser.parse(xml) as Node;
  const suites: Node[] = [];
  if (doc.testsuites) collectSuites(doc.testsuites as Node, suites);
  else collectSuites(doc, suites);

  const byKey = new Map<string, Case>();
  for (const suite of suites) {
    for (const tc of (suite.testcase as Node[] | undefined) ?? []) {
      const name = String(tc['@name'] ?? '');
      const classname = String(tc['@classname'] ?? suite['@name'] ?? '');
      const file = (tc['@file'] ?? suite['@file']) as string | undefined;
      const key = `${file ?? classname}::${name}`;
      const c: Case = byKey.get(key) ?? {
        key, name, classname, file, suite: String(suite['@name'] ?? ''), attempts: [], skipped: false,
      };
      const dur = tc['@time'] != null ? Math.round(Number(tc['@time']) * 1000) : undefined;
      const fails = [...((tc.failure as Node[]) ?? []), ...((tc.error as Node[]) ?? [])];
      const reruns = [
        ...((tc.rerunFailure as Node[]) ?? []), ...((tc.rerunError as Node[]) ?? []),
      ];
      const flakies = [
        ...((tc.flakyFailure as Node[]) ?? []), ...((tc.flakyError as Node[]) ?? []),
      ];
      // Surefire: flakyFailure = earlier failed attempts of a test that finally passed.
      for (const f of flakies) c.attempts.push({ retry: c.attempts.length, status: 'failed', error: errorFrom(f) });
      if (fails.length) {
        for (const f of reruns) c.attempts.push({ retry: c.attempts.length, status: 'failed', error: errorFrom(f) });
        c.attempts.push({ retry: c.attempts.length, status: 'failed', durationMs: dur, error: errorFrom(fails[0]!) });
      } else if (tc.skipped !== undefined) {
        c.skipped = true;
      } else {
        c.attempts.push({ retry: c.attempts.length, status: 'passed', durationMs: dur });
      }
      const so = stripAnsi(text(tc['system-out']));
      const se = stripAnsi(text(tc['system-err']));
      if (so) c.stdout = so;
      if (se) c.stderr = se;
      byKey.set(key, c);
    }
  }

  const failures: TestFailure[] = [];
  let passed = 0;
  let skipped = 0;
  for (const c of byKey.values()) {
    if (c.skipped && c.attempts.length === 0) { skipped++; continue; }
    const anyFail = c.attempts.some((a) => a.status === 'failed');
    if (!anyFail) { passed++; continue; }
    const lastStatus = c.attempts[c.attempts.length - 1]!.status;
    const lastFail = [...c.attempts].reverse().find((a) => a.status === 'failed')!;
    const titlePath = [c.suite, c.name].filter(Boolean);
    failures.push({
      id: c.key,
      title: c.name,
      titlePath,
      file: c.file,
      source: 'junit',
      outcome: lastStatus === 'passed' ? 'flaky' : 'failed',
      error: lastFail.error ?? { message: 'Failure' },
      attempts: c.attempts,
      stdout: c.stdout,
      stderr: c.stderr,
    });
  }
  const flaky = failures.filter((f) => f.outcome === 'flaky').length;
  return {
    source: 'junit',
    totals: { total: byKey.size, passed, failed: failures.length - flaky, flaky, skipped },
    failures,
  };
}
