/**
 * Common failure format. Every adapter (JUnit XML, Playwright JSON, later others)
 * produces a TestRun; the triage engine and the comment renderer only ever see this.
 */

export type Category = 'real_bug' | 'flaky' | 'environment' | 'test_code';
/** `unknown` only appears when no LLM is configured and no rule fired. */
export type Verdict = Category | 'unknown';
export type Confidence = 'high' | 'medium' | 'low';

export type AttemptStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';

export interface ErrorInfo {
  /** First line(s) of the error, ANSI stripped. */
  message: string;
  stack?: string;
  /** Source excerpt around the failing line, if the reporter gives one. */
  snippet?: string;
  /** Where the error was thrown (often the test file). */
  location?: { file: string; line?: number; column?: number };
}

export interface Attempt {
  /** 0 = first run, 1 = first retry, ... */
  retry: number;
  status: AttemptStatus;
  durationMs?: number;
  error?: ErrorInfo;
}

export interface Attachment {
  name: string;
  contentType?: string;
  /** Path on disk in the CI workspace (screenshot, trace, video). */
  path?: string;
}

export interface TestFailure {
  /** Stable id: file + title path. Used to match bench labels and history. */
  id: string;
  title: string;
  titlePath: string[];
  file?: string;
  line?: number;
  /** Which adapter produced this (playwright, junit). */
  source: 'playwright' | 'junit';
  project?: string;
  /** failed = failed on every attempt; flaky = failed then passed on a retry. */
  outcome: 'failed' | 'flaky';
  /** Error of the last failing attempt. */
  error: ErrorInfo;
  attempts: Attempt[];
  /** Last few step titles before the failure (Playwright only). */
  steps?: string[];
  stdout?: string;
  stderr?: string;
  attachments?: Attachment[];
}

export interface TestRun {
  source: 'playwright' | 'junit';
  totals: { total: number; passed: number; failed: number; flaky: number; skipped: number };
  failures: TestFailure[];
}

/** Context about the change under test (from the PR). Optional: bench runs have none. */
export interface ChangeContext {
  files: { path: string; patch?: string }[];
}

export interface Signal {
  /** Machine name, e.g. passed_on_retry, network_error. */
  name: string;
  /** Category this signal points to. */
  suggests: Category;
  /** high = a rule may decide on its own. */
  strength: Confidence;
  detail: string;
}

export interface TriageResult {
  failureId: string;
  verdict: Verdict;
  confidence: Confidence;
  cause: string;
  fix: string;
  signals: Signal[];
  decidedBy: 'rule' | 'llm' | 'rule+llm' | 'none';
}
