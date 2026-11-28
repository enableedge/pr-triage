import type { Verdict } from './schema.ts';
import type { TriageReport } from './triage.ts';
import { firstLines, truncate } from './util.ts';

export const MARKER = '<!-- enableedge-pr-triage -->';

const LABEL: Record<Verdict, string> = {
  real_bug: '🐞 Real bug',
  flaky: '🎲 Flaky',
  environment: '🌩️ Environment',
  test_code: '🧪 Test code',
  unknown: '❔ Unclassified',
};
const ORDER: Verdict[] = ['real_bug', 'test_code', 'environment', 'flaky', 'unknown'];

function esc(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export interface RenderOptions {
  runUrl?: string;
}

export function renderComment(report: TriageReport, opts: RenderOptions = {}): string {
  const { run, groups } = report;
  const n = run.failures.length;
  const lines: string[] = [MARKER];

  if (n === 0) {
    lines.push('### ✅ No failed tests', '', `${run.totals.passed} passed, ${run.totals.skipped} skipped.`);
    return lines.join('\n');
  }

  const counts = new Map<Verdict, number>();
  for (const { group, result } of groups) counts.set(result.verdict, (counts.get(result.verdict) ?? 0) + group.failures.length);
  const summary = ORDER.filter((v) => counts.get(v)).map((v) => `${LABEL[v]} **${counts.get(v)}**`).join(' · ');

  lines.push(
    `### Test failure triage: ${n} failing test${n === 1 ? '' : 's'}`,
    '',
    summary,
    '',
    '| Verdict | Test | Likely cause |',
    '|---|---|---|',
  );
  const sorted = [...groups].sort((a, b) => ORDER.indexOf(a.result.verdict) - ORDER.indexOf(b.result.verdict));
  for (const { group, result } of sorted) {
    const f = group.failures[0]!;
    const name = group.failures.length > 1 ? `${f.title} <sub>+${group.failures.length - 1} more with the same error</sub>` : f.title;
    const conf = result.confidence === 'high' ? '' : ` <sub>(${result.confidence})</sub>`;
    lines.push(`| ${LABEL[result.verdict]}${conf} | ${esc(name)} | ${esc(truncate(result.cause, 220))} |`);
  }

  lines.push('', '<details><summary>Details and suggested fixes</summary>', '');
  for (const { group, result } of sorted) {
    const f = group.failures[0]!;
    lines.push(`#### ${LABEL[result.verdict]}: ${f.titlePath.join(' › ')}`);
    if (f.file) lines.push(`\`${f.file}${f.line ? `:${f.line}` : ''}\``);
    lines.push('', `**Cause:** ${result.cause}`, '', `**Fix:** ${result.fix}`, '');
    if (f.attempts.length > 1) lines.push(`Attempts: ${f.attempts.map((a) => a.status).join(' → ')}`, '');
    lines.push('```', truncate(firstLines(f.error.message, 12), 1200), '```');
    if (group.failures.length > 1) {
      lines.push(`Also affected: ${group.failures.slice(1, 11).map((x) => `\`${x.title}\``).join(', ')}${group.failures.length > 11 ? ', …' : ''}`);
    }
    const ev = result.signals.filter((s) => s.strength !== 'low').map((s) => s.detail);
    if (ev.length) lines.push(`<sub>Evidence: ${ev.join('; ')}</sub>`);
    lines.push('');
  }
  lines.push('</details>', '');

  const engine = report.llm
    ? `${report.llm.provider}/${report.llm.model}${report.llm.error ? ` (model call failed, showing rule-based results: ${truncate(report.llm.error, 120)})` : ''}`
    : 'rules only (no LLM configured)';
  const extra = report.skippedGroups ? ` · ${report.skippedGroups} more failure group(s) not analysed (cap)` : '';
  lines.push(
    `<sub>Enable Edge PR Triage · ${engine}${extra}${opts.runUrl ? ` · [CI run](${opts.runUrl})` : ''} · Wrong verdict? Reply with what it really was.</sub>`,
  );
  return lines.join('\n');
}
