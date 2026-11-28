import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePlaywrightJson, parseJunitXml } from '../src/adapters/index.ts';
import { extractSignals, strongestSignal } from '../src/signals.ts';
import { triage, parseLlmJson } from '../src/triage.ts';
import { renderComment, MARKER } from '../src/comment.ts';
import type { LlmProvider } from '../src/llm/providers.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('playwright json: failures, retries, flaky outcome, ANSI stripped', () => {
  const run = parsePlaywrightJson(fx('playwright-bench.json'));
  assert.equal(run.failures.length, 12);
  assert.equal(run.totals.flaky, 1);
  const flaky = run.failures.find((f) => f.outcome === 'flaky')!;
  assert.deepEqual(flaky.attempts.map((a) => a.status), ['failed', 'passed']);
  for (const f of run.failures) assert.ok(!f.error.message.includes('\u001b['), 'ANSI stripped');
  const del = run.failures.find((f) => f.title === 'deleting a todo removes it')!;
  assert.equal(del.attempts.length, 3);
  assert.match(del.error.message, /Expected: 404/);
});

test('junit (playwright): one failure per test, attempts merged', () => {
  const run = parseJunitXml(fx('playwright-junit.xml'));
  assert.ok(run.failures.length >= 11);
  assert.ok(run.failures.every((f) => f.source === 'junit'));
});

test('junit (surefire): flakyFailure => flaky, rerunFailure => attempts', () => {
  const run = parseJunitXml(fx('surefire-rerun.xml'));
  assert.equal(run.totals.total, 3);
  const flaky = run.failures.find((f) => f.title === 'loginWithValidUser')!;
  assert.equal(flaky.outcome, 'flaky');
  const real = run.failures.find((f) => f.title === 'showsProfileName')!;
  assert.equal(real.outcome, 'failed');
  assert.equal(real.attempts.length, 2);
  assert.match(real.error.message, /AssertionError: expected \[Asha\]/);
});

test('signals: PR diff breaks the real-bug / test-code tie', () => {
  const run = parseJunitXml(fx('surefire-rerun.xml'));
  const f = { ...run.failures.find((x) => x.title === 'showsProfileName')!, file: 'src/test/java/com/enableedge/LoginTest.java' };
  const onlyTests = strongestSignal(extractSignals(f, { files: [{ path: 'src/test/java/com/enableedge/LoginTest.java' }] }))!;
  assert.equal(onlyTests.suggests, 'test_code');
  const onlyApp = strongestSignal(extractSignals(f, { files: [{ path: 'src/main/java/com/enableedge/Profile.java' }] }))!;
  assert.equal(onlyApp.suggests, 'real_bug');
});

test('high-strength rule overrides a disagreeing LLM; LLM decides ambiguous cases', async () => {
  const run = parsePlaywrightJson(fx('playwright-bench.json'));
  const fake: LlmProvider = {
    name: 'ollama', model: 'fake',
    async complete(_s, user) {
      const ids = [...user.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]);
      return JSON.stringify({ results: ids.map((id) => ({ id, category: 'real_bug', confidence: 'high', cause: 'c', fix: 'f' })) });
    },
  };
  const rep = await triage(run, { llm: fake, batchSize: 50 });
  const by = (t: string) => rep.groups.find((g) => g.group.failures[0]!.title === t)!.result;
  assert.equal(by('completes a todo from the list').verdict, 'test_code'); // strict mode rule wins
  assert.equal(by('reports live stats').verdict, 'flaky'); // passed on retry wins
  assert.equal(by('can type into the new todo field').verdict, 'real_bug'); // low-strength rule: LLM decides
});

test('llm json parsing tolerates trailing text and a second object', () => {
  const items = parseLlmJson('{"results":[{"id":"a","category":"flaky","cause":"x {y} \\"z\\""}]}\n\n{"note":"extra"}');
  assert.equal(items[0]!.category, 'flaky');
});

test('llm json parsing tolerates code fences', () => {
  assert.equal(parseLlmJson('```json\n{"results":[{"id":"a","category":"flaky"}]}\n```')[0]!.category, 'flaky');
});

test('comment: marker first, one row per group', async () => {
  const run = parsePlaywrightJson(fx('playwright-bench.json'));
  const body = renderComment(await triage(run));
  assert.ok(body.startsWith(MARKER));
  assert.equal((body.match(/^\| (🐞|🎲|🌩️|🧪|❔)/gmu) ?? []).length, 12);
});
