/**
 * Local use: tsx src/cli.ts <report...> [--provider ollama --model qwen3:8b --base-url ...] [--workspace dir] [--json]
 * Prints the PR comment markdown (or JSON results) to stdout.
 */
import { loadReports } from './adapters/index.ts';
import { renderComment } from './comment.ts';
import { createProvider, type ProviderName } from './llm/providers.ts';
import { triage } from './triage.ts';

const args = process.argv.slice(2);
const flags: Record<string, string> = {};
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a === '--json') flags.json = '1';
  else if (a.startsWith('--')) flags[a.slice(2)] = args[++i] ?? '';
  else files.push(a);
}
if (!files.length) {
  console.error('usage: tsx src/cli.ts <report.json|junit.xml>... [--provider gemini|groq|openai|ollama|none] [--model m] [--base-url u] [--workspace dir] [--json]');
  process.exit(2);
}

const provider = (flags.provider || process.env.TRIAGE_PROVIDER || 'none') as ProviderName;
const apiKey = flags['api-key'] || process.env.TRIAGE_API_KEY || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY;
const llm = createProvider({ provider, model: flags.model, apiKey, baseUrl: flags['base-url'] });
const run = loadReports(files);
const report = await triage(run, { llm, workspace: flags.workspace, log: (m) => console.error(m) });
if (flags.json) {
  console.log(JSON.stringify(report.groups.map(({ group, result }) => ({ ids: group.failures.map((f) => f.id), ...result })), null, 2));
} else {
  console.log(renderComment(report));
}
