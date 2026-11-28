/**
 * Score triage against a labelled bench.
 *   tsx bench/score.ts <labels.json> <report> [--workspace dir] [--provider ...] [--model ...] [--base-url ...] [--out file]
 * Labels are keyed by test title. Prints a confusion table and per-test lines.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { loadReports } from '../src/adapters/index.ts';
import { createProvider, type ProviderName } from '../src/llm/providers.ts';
import { triage } from '../src/triage.ts';

const args = process.argv.slice(2);
const flags: Record<string, string> = {};
const pos: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a.startsWith('--')) flags[a.slice(2)] = args[++i] ?? '';
  else pos.push(a);
}
const [labelsPath, ...reports] = pos;
if (!labelsPath || !reports.length) {
  console.error('usage: tsx bench/score.ts <labels.json> <report>... [--workspace dir] [--provider p] [--model m] [--base-url u] [--out file]');
  process.exit(2);
}

const labels = JSON.parse(readFileSync(labelsPath, 'utf8')) as Record<string, { label: string; ambiguous?: boolean }>;
const run = loadReports(reports);
const llm = createProvider({
  provider: (flags.provider || 'none') as ProviderName,
  model: flags.model,
  baseUrl: flags['base-url'],
  apiKey: process.env.TRIAGE_API_KEY,
  timeoutMs: 600_000,
});
const t0 = Date.now();
const report = await triage(run, { llm, workspace: flags.workspace, batchSize: Number(flags.batch || 4), log: (m) => console.error(m) });

const rows: { title: string; expected: string; got: string; conf: string; by: string; ok: boolean; ambiguous: boolean; cause: string }[] = [];
for (const { group, result } of report.groups) {
  for (const f of group.failures) {
    const l = labels[f.title];
    if (!l) { console.error(`no label for "${f.title}"`); continue; }
    rows.push({ title: f.title, expected: l.label, got: result.verdict, conf: result.confidence, by: result.decidedBy, ok: l.label === result.verdict, ambiguous: !!l.ambiguous, cause: result.cause });
  }
}
const missing = Object.keys(labels).filter((k) => !k.startsWith('_') && !rows.some((r) => r.title === k));

const correct = rows.filter((r) => r.ok).length;
const clear = rows.filter((r) => !r.ambiguous);
const engine = llm ? `${llm.name}/${llm.model}` : 'rules only';
console.log(`\nEngine: ${engine}  (${((Date.now() - t0) / 1000).toFixed(1)}s)${report.llm?.error ? `  LLM ERROR: ${report.llm.error}` : ''}`);
console.log(`Accuracy: ${correct}/${rows.length} = ${Math.round((100 * correct) / Math.max(1, rows.length))}%   (excluding ambiguous: ${clear.filter((r) => r.ok).length}/${clear.length})`);
if (missing.length) console.log(`Labelled but did not fail: ${missing.join('; ')}`);
console.log('');
for (const r of rows) {
  console.log(`${r.ok ? 'OK  ' : 'MISS'} ${r.expected.padEnd(11)} → ${r.got.padEnd(11)} ${r.conf.padEnd(6)} ${r.by.padEnd(8)} ${r.title}${r.ambiguous ? ' [ambiguous]' : ''}`);
  if (!r.ok) console.log(`       cause: ${r.cause.slice(0, 200)}`);
}
if (flags.out) writeFileSync(flags.out, JSON.stringify({ engine, correct, total: rows.length, rows }, null, 2));
