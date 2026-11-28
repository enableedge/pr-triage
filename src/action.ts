import { appendFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadReports } from './adapters/index.ts';
import { renderComment } from './comment.ts';
import { GitHub, prNumberFromEvent } from './github.ts';
import { createProvider, type ProviderName } from './llm/providers.ts';
import type { ChangeContext } from './schema.ts';
import { triage } from './triage.ts';

/** GitHub Action entry. Inputs arrive as INPUT_* env vars; no @actions/core needed. */
function input(name: string, def = ''): string {
  return (process.env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] ?? def).trim();
}

function expandReports(spec: string, root: string): string[] {
  const out: string[] = [];
  for (const raw of spec.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)) {
    const p = join(root, raw);
    if (!existsSync(p)) continue;
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p)) if (/\.(xml|json)$/i.test(f)) out.push(join(p, f));
    } else out.push(p);
  }
  return out;
}

async function main() {
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const reports = expandReports(input('report', 'test-results/results.json'), workspace);
  if (!reports.length) {
    console.log(`No report found at "${input('report', 'test-results/results.json')}"; nothing to triage.`);
    return;
  }
  console.log(`Reading ${reports.length} report(s): ${reports.join(', ')}`);
  const run = loadReports(reports);
  console.log(`Tests: ${run.totals.total}, failed: ${run.totals.failed}, flaky: ${run.totals.flaky}`);

  const token = input('github-token') || process.env.GITHUB_TOKEN || '';
  const repo = process.env.GITHUB_REPOSITORY || '';
  const pr = Number(input('pr-number')) || prNumberFromEvent();
  const gh = token && repo ? new GitHub(token, repo) : undefined;

  if (run.failures.length === 0 && input('comment-on-success', 'false') !== 'true') {
    console.log('No failures; not commenting.');
    return;
  }

  let change: ChangeContext | undefined;
  if (gh && pr) {
    try { change = await gh.changedFiles(pr); } catch (e) { console.log(`Could not read PR files: ${(e as Error).message}`); }
  }

  const provider = (input('provider', 'none') || 'none') as ProviderName;
  let llm;
  try {
    llm = createProvider({ provider, model: input('model') || undefined, apiKey: input('api-key') || undefined, baseUrl: input('base-url') || undefined });
  } catch (e) {
    console.log(`LLM disabled: ${(e as Error).message}`);
  }

  const report = await triage(run, { llm, change, workspace, maxGroups: Number(input('max-failures', '25')), log: console.log });
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const body = renderComment(report, { runUrl });

  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, body + '\n');
  if (gh && pr) {
    const url = await gh.upsertComment(pr, body);
    console.log(`Comment: ${url}`);
  } else {
    console.log('Not a pull request (or no token); wrote the job summary only.');
  }
}

main().catch((e) => {
  // Never fail the user's build because triage broke.
  console.log(`::warning::Enable Edge PR Triage failed: ${(e as Error).message}`);
});
