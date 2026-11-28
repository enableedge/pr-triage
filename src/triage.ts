import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { Category, ChangeContext, Confidence, Signal, TestFailure, TestRun, TriageResult, Verdict } from './schema.ts';
import { extractSignals, strongestSignal } from './signals.ts';
import type { LlmProvider } from './llm/providers.ts';
import { firstLines, headTail, truncate } from './util.ts';

export interface TriageOptions {
  llm?: LlmProvider;
  change?: ChangeContext;
  /** Repo root, used to read test source around the failing line. */
  workspace?: string;
  /** Max distinct failure groups sent to the LLM (cost cap). */
  maxGroups?: number;
  /** Failure groups per LLM request. */
  batchSize?: number;
  log?: (msg: string) => void;
}

export interface FailureGroup {
  key: string;
  failures: TestFailure[];
}

export interface TriageReport {
  run: TestRun;
  groups: { group: FailureGroup; result: TriageResult }[];
  llm?: { provider: string; model: string; error?: string };
  skippedGroups: number;
}

const CATEGORIES: Category[] = ['real_bug', 'flaky', 'environment', 'test_code'];

/** Same normalised first error line => same root cause (e.g. 40 tests hitting a dead service). */
export function groupKey(f: TestFailure): string {
  const line = firstLines(f.error.message, 1)
    .replace(/\d+(\.\d+)?/g, 'N')
    .replace(/(["'`]).*?\1/g, 'S')
    .replace(/\s+/g, ' ')
    .trim();
  return `${f.outcome}|${line}`;
}

export function groupFailures(failures: TestFailure[]): FailureGroup[] {
  const m = new Map<string, TestFailure[]>();
  for (const f of failures) {
    const k = groupKey(f);
    // Assertion and locator failures differ per test even with the same wording; never merge those.
    const generic = /^(failed|flaky)\|(Error: )?(expect|Timed out|locator|TimeoutError)/i.test(k);
    const key = generic ? `${k}|${f.id}` : k;
    m.set(key, [...(m.get(key) ?? []), f]);
  }
  return [...m.entries()].map(([key, fs]) => ({ key, failures: fs }));
}

function sourceExcerpt(f: TestFailure, workspace?: string): string | undefined {
  const loc = f.error.location;
  const file = loc?.file ?? f.file;
  const line = loc?.line ?? f.line;
  if (!file || !line) return undefined;
  const candidates = isAbsolute(file) ? [file] : [join(workspace ?? '.', file), join(workspace ?? '.', 'tests', file)];
  const path = candidates.find((p) => existsSync(p));
  if (!path) return undefined;
  const lines = readFileSync(path, 'utf8').split('\n');
  // Start from the test's declaration if we know it, so the model sees setup and the assertion.
  const start = Math.max(0, Math.min(line - 25, (f.line ?? line) - 2));
  const end = Math.min(lines.length, line + 5);
  return lines
    .slice(start, end)
    .map((l, i) => `${String(start + i + 1).padStart(4)}${start + i + 1 === line ? ' >' : '  '} ${l}`)
    .join('\n');
}

function describe(group: FailureGroup, signals: Signal[], opts: TriageOptions): Record<string, unknown> {
  const f = group.failures[0]!;
  const attempts = f.attempts.map((a) => `#${a.retry} ${a.status}${a.durationMs != null ? ` ${a.durationMs}ms` : ''}${a.error ? `: ${truncate(firstLines(a.error.message, 1), 160)}` : ''}`);
  const stackFrames = (f.error.stack ?? '')
    .split('\n')
    .filter((l) => /^\s*at /.test(l) && !/node_modules|node:internal/.test(l))
    .slice(0, 6)
    .join('\n');
  return {
    id: group.key,
    test: f.titlePath.join(' > '),
    file: f.file,
    affectedTests: group.failures.length,
    outcome: f.outcome,
    attempts,
    error: headTail(f.error.message, 1800),
    stack: stackFrames || undefined,
    source: sourceExcerpt(f, opts.workspace) ?? (f.error.snippet ? truncate(f.error.snippet, 1500) : undefined),
    lastSteps: f.steps?.length ? f.steps : undefined,
    stdoutTail: f.stdout ? headTail(f.stdout.slice(-600), 600) : undefined,
    signals: signals.map((s) => `${s.name} (${s.strength}, suggests ${s.suggests}): ${s.detail}`),
  };
}

export const SYSTEM_PROMPT = `You triage failed automated tests in a pull request's CI run. For each failure, pick exactly one category:

- real_bug: the application under test behaves wrongly; the test is correct. Typical: assertion shows the app returned a wrong value/status/text, an element the app should render is missing because the app changed, an app exception.
- flaky: the result is non-deterministic. Typical: passed on retry; a race between the test and async UI/network (non-retrying reads like textContent()/innerText()/count() checked immediately after an action, fixed sleeps, tight timeouts on slow-but-working operations); order or shared-state dependence.
- environment: infrastructure outside both app logic and test logic. Typical: DNS/connection refused/unreachable hosts, a dependency or database down (5xx from upstream), browser or runner setup, missing secrets/config, CI resource limits.
- test_code: the test itself is wrong. Typical: selector that does not match the app (typo, wrong test id), strict-mode violations, wrong expected value written in the test, runtime errors (TypeError/ReferenceError) inside test code, bad test setup.

Decide from evidence, in this order: the error text, the test source, the attempts, the signals, the PR's changed files. A signal marked "high" is almost always right. If the test looks correct and the app output looks wrong, choose real_bug. If you cannot tell real_bug from test_code, say which evidence would decide it in "cause" and use confidence "low".

"cause": one or two plain sentences on the most likely cause, quoting the decisive value or line.
"fix": one concrete next step (a code change, a config change, or what to check). No generic advice.

Answer with JSON only: {"results":[{"id":"<id as given>","category":"real_bug|flaky|environment|test_code","confidence":"high|medium|low","cause":"...","fix":"..."}]}`;

function changeSummary(change?: ChangeContext): string {
  if (!change?.files.length) return 'Changed files in this PR: (not available)';
  let budget = 4000;
  const parts = [`Changed files in this PR (${change.files.length}):`];
  for (const c of change.files.slice(0, 40)) {
    parts.push(`- ${c.path}`);
  }
  for (const c of change.files) {
    if (!c.patch || budget <= 0) continue;
    const p = truncate(c.patch, Math.min(1200, budget));
    budget -= p.length;
    parts.push(`\n--- patch ${c.path}\n${p}`);
  }
  return parts.join('\n');
}

interface LlmItem { id?: string; category?: string; confidence?: string; cause?: string; fix?: string }

/** First balanced JSON object in the text (models sometimes add prose or a second object after it). */
function firstJsonObject(text: string): string {
  const start = text.indexOf('{');
  if (start < 0) return text;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

export function parseLlmJson(text: string): LlmItem[] {
  const cleaned = text.replace(/```(json)?/g, '').trim();
  const obj = JSON.parse(cleaned.trimStart().startsWith('[') ? cleaned : firstJsonObject(cleaned)) as { results?: LlmItem[] } | LlmItem[];
  return Array.isArray(obj) ? obj : obj.results ?? [];
}

function ruleResult(id: string, signals: Signal[]): TriageResult {
  const top = strongestSignal(signals);
  if (!top) {
    return { failureId: id, verdict: 'unknown', confidence: 'low', cause: 'No rule matched and no LLM is configured.', fix: 'Configure an LLM provider for a full diagnosis.', signals, decidedBy: 'none' };
  }
  return {
    failureId: id,
    verdict: top.suggests,
    confidence: top.strength,
    cause: top.detail + '.',
    fix: defaultFix(top.name),
    signals,
    decidedBy: 'rule',
  };
}

function defaultFix(signal: string): string {
  switch (signal) {
    case 'passed_on_retry': return 'Find the timing or shared-state dependency; replace fixed waits and non-retrying reads with web-first assertions.';
    case 'dns_failure':
    case 'connection_refused':
    case 'network_unreachable': return 'Check that the target URL/service is correct and up for CI (base URL, secrets, service containers, webServer start).';
    case 'browser_missing': return 'Install browsers in CI (e.g. `npx playwright install --with-deps`) or match the cached browser version.';
    case 'strict_mode_violation': return 'Make the locator unique (filter by text/test id, or use .first() only if any match is acceptable).';
    case 'runtime_error_in_test': return 'Fix the error in the test code at the reported line.';
    default: return 'See the error and source excerpt above.';
  }
}

export async function triage(run: TestRun, opts: TriageOptions = {}): Promise<TriageReport> {
  const log = opts.log ?? (() => {});
  const groups = groupFailures(run.failures);
  const maxGroups = opts.maxGroups ?? 25;
  const results = new Map<string, TriageResult>();
  const signalsByGroup = new Map<string, Signal[]>();

  for (const g of groups) {
    const signals = extractSignals(g.failures[0]!, opts.change, sourceExcerpt(g.failures[0]!, opts.workspace));
    signalsByGroup.set(g.key, signals);
    results.set(g.key, ruleResult(g.key, signals));
  }

  let llmError: string | undefined;
  if (opts.llm) {
    const toAsk = groups.slice(0, maxGroups);
    const batchSize = opts.batchSize ?? 8;
    for (let i = 0; i < toAsk.length; i += batchSize) {
      const batch = toAsk.slice(i, i + batchSize);
      const user = [
        changeSummary(opts.change),
        '',
        `Failures (${batch.length}):`,
        JSON.stringify(batch.map((g) => describe(g, signalsByGroup.get(g.key)!, opts)), null, 1),
      ].join('\n');
      try {
        const t0 = Date.now();
        let items: LlmItem[];
        try {
          items = parseLlmJson(await opts.llm.complete(SYSTEM_PROMPT, user));
        } catch (e) {
          log(`llm batch ${i / batchSize + 1} retrying after: ${(e as Error).message}`);
          items = parseLlmJson(await opts.llm.complete(SYSTEM_PROMPT, user));
        }
        log(`llm batch ${i / batchSize + 1}: ${Date.now() - t0}ms, ${user.length} chars in`);
        batch.forEach((g, idx) => {
          // Prefer id match; fall back to position (small models sometimes mangle ids).
          const it = items.find((x) => x.id === g.key) ?? items[idx];
          if (!it) return;
          results.set(g.key, merge(g.key, signalsByGroup.get(g.key)!, it));
        });
      } catch (e) {
        llmError = (e as Error).message;
        log(`llm batch failed: ${llmError}`);
      }
    }
  }

  return {
    run,
    groups: groups.map((g) => ({ group: g, result: results.get(g.key)! })),
    llm: opts.llm ? { provider: opts.llm.name, model: opts.llm.model, error: llmError } : undefined,
    skippedGroups: opts.llm ? Math.max(0, groups.length - maxGroups) : 0,
  };
}

/** A high-strength rule keeps its category; the LLM still supplies cause and fix. */
function merge(id: string, signals: Signal[], it: LlmItem): TriageResult {
  const llmCat = CATEGORIES.includes(it.category as Category) ? (it.category as Category) : undefined;
  const llmConf: Confidence = ['high', 'medium', 'low'].includes(it.confidence ?? '') ? (it.confidence as Confidence) : 'medium';
  const top = strongestSignal(signals);
  const ruleWins = top?.strength === 'high' && llmCat !== top.suggests;
  const verdict: Verdict = ruleWins ? top!.suggests : llmCat ?? top?.suggests ?? 'unknown';
  return {
    failureId: id,
    verdict,
    confidence: ruleWins ? 'medium' : llmConf,
    cause: ruleWins
      ? `${top!.detail}. (Model suggested ${llmCat ?? 'something else'}: ${(it.cause ?? '').trim()})`
      : (it.cause ?? '').trim() || top?.detail || '',
    fix: ruleWins ? defaultFix(top!.name) : (it.fix ?? '').trim() || (top ? defaultFix(top.name) : ''),
    signals,
    decidedBy: ruleWins ? 'rule' : top?.strength === 'high' ? 'rule+llm' : 'llm',
  };
}
