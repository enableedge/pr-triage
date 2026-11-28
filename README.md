# Enable Edge PR Triage

Playwright failures explained in your PR. When CI tests fail, one PR comment says, for each failure,
whether it is a **real bug**, **flaky**, **environment/infra**, or **test code**, with the likely cause and a fix.

```yaml
- run: npx playwright test
  continue-on-error: true
- uses: enableedge/pr-triage@v0
  if: always()
  with:
    report: test-results/results.json   # Playwright JSON, or any JUnit XML (Cypress, Jest, pytest, TestNG...)
    provider: gemini                    # gemini | groq | openai | ollama | none
    api-key: ${{ secrets.TRIAGE_GEMINI_KEY }}
```

The job needs `permissions: pull-requests: write`. Triage never fails your build.

## How it works

```
[Adapters] -> [Common failure format] -> [Signals + LLM triage] -> [PR comment]
```

- `src/adapters/` Playwright JSON (retries, error location, source snippet, attachments) and JUnit XML
  (universal fallback; understands Surefire `flakyFailure`/`rerunFailure` and repeated testcases).
- `src/schema.ts` the common format every adapter produces.
- `src/signals.ts` deterministic rules: passed-on-retry, DNS/connection errors, strict-mode violations,
  runtime errors in test files, non-retrying reads, and what the PR changed (tests only vs app only).
  High-strength rules decide on their own; the rest are hints to the model.
- `src/triage.ts` groups identical errors (one model call per root cause, not per test), batches them,
  and merges model output with rules. A high-strength rule keeps its category if the model disagrees.
- `src/comment.ts` one comment, updated in place on re-runs.

## Data sent to the model

Error text, stack frames from test code, about 30 lines of the failing test's source, and the PR's
changed file names and patches (capped at ~4 KB). With `provider: none` nothing leaves the runner.
Free tiers of hosted models may use inputs for training; use `ollama` or a paid tier for private code.

## Local use

```bash
npm install
npx tsx src/cli.ts path/to/results.json --workspace path/to/tests [--provider ollama --model qwen3:8b]
npx tsx bench/score.ts labels.json results.json --workspace tests [--provider ...]
npm test && npm run build   # build writes dist/index.cjs, which the Action runs
```
