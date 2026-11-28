import type { Attempt, AttemptStatus, ErrorInfo, TestFailure, TestRun } from '../schema.ts';
import { stripAnsi } from '../util.ts';

/** Subset of Playwright's JSON reporter output that we read. */
interface PwError {
  message?: string;
  stack?: string;
  snippet?: string;
  location?: { file: string; line?: number; column?: number };
}
interface PwStep {
  title: string;
  error?: PwError;
  steps?: PwStep[];
}
interface PwResult {
  retry: number;
  status: AttemptStatus;
  duration?: number;
  error?: PwError;
  errors?: PwError[];
  stdout?: { text?: string }[];
  stderr?: { text?: string }[];
  attachments?: { name: string; contentType?: string; path?: string }[];
  steps?: PwStep[];
}
interface PwTest {
  projectName?: string;
  status: 'expected' | 'unexpected' | 'flaky' | 'skipped';
  results: PwResult[];
}
interface PwSpec {
  title: string;
  file?: string;
  line?: number;
  tests: PwTest[];
}
interface PwSuite {
  title: string;
  file?: string;
  specs?: PwSpec[];
  suites?: PwSuite[];
}
interface PwReport {
  suites?: PwSuite[];
  stats?: { expected?: number; unexpected?: number; flaky?: number; skipped?: number };
  errors?: PwError[];
}

function toError(e: PwError | undefined): ErrorInfo | undefined {
  if (!e) return undefined;
  return {
    message: stripAnsi(e.message ?? e.stack ?? 'Unknown error').trim(),
    stack: e.stack ? stripAnsi(e.stack) : undefined,
    snippet: e.snippet ? stripAnsi(e.snippet) : undefined,
    location: e.location,
  };
}

function flattenSteps(steps: PwStep[] | undefined, out: string[] = []): string[] {
  for (const s of steps ?? []) {
    out.push(s.error ? `${s.title}  ✗` : s.title);
    flattenSteps(s.steps, out);
  }
  return out;
}

export function isPlaywrightJson(text: string): boolean {
  const t = text.trimStart();
  return t.startsWith('{') && t.includes('"suites"') && t.includes('"specs"');
}

export function parsePlaywrightJson(text: string): TestRun {
  const report = JSON.parse(text) as PwReport;
  const failures: TestFailure[] = [];
  let total = 0;
  let passed = 0;
  let skipped = 0;

  const walk = (suite: PwSuite, path: string[], file?: string) => {
    const here = suite.title && suite.title !== file ? [...path, suite.title] : path;
    const suiteFile = suite.file ?? file;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        total++;
        if (test.status === 'skipped') { skipped++; continue; }
        if (test.status === 'expected') { passed++; continue; }
        // unexpected or flaky
        const results = [...test.results].sort((a, b) => a.retry - b.retry);
        const attempts: Attempt[] = results.map((r) => ({
          retry: r.retry,
          status: r.status,
          durationMs: r.duration,
          error: toError(r.error ?? r.errors?.[0]),
        }));
        const lastFailed = [...results].reverse().find((r) => r.status !== 'passed' && r.status !== 'skipped');
        const ref = lastFailed ?? results[results.length - 1];
        const error = toError(ref?.error ?? ref?.errors?.[0]) ?? { message: `Test ended with status ${ref?.status}` };
        const titlePath = [...here.filter(Boolean), spec.title];
        const specFile = spec.file ?? suiteFile;
        failures.push({
          id: `${specFile ?? ''}::${titlePath.join(' > ')}`,
          title: spec.title,
          titlePath,
          file: specFile,
          line: spec.line,
          source: 'playwright',
          project: test.projectName || undefined,
          outcome: test.status === 'flaky' ? 'flaky' : 'failed',
          error,
          attempts,
          steps: flattenSteps(ref?.steps).slice(-8),
          stdout: (ref?.stdout ?? []).map((s) => s.text ?? '').join(''),
          stderr: (ref?.stderr ?? []).map((s) => s.text ?? '').join(''),
          attachments: (ref?.attachments ?? [])
            .filter((a) => a.path)
            .map((a) => ({ name: a.name, contentType: a.contentType, path: a.path })),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, here, suiteFile);
  };

  for (const s of report.suites ?? []) walk(s, [], s.file);

  const flaky = failures.filter((f) => f.outcome === 'flaky').length;
  return {
    source: 'playwright',
    totals: { total, passed, failed: failures.length - flaky, flaky, skipped },
    failures,
  };
}
