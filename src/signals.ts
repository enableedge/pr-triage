import type { ChangeContext, Confidence, Signal, TestFailure } from './schema.ts';

/**
 * Deterministic signals pulled from a failure. They do two jobs:
 *  1. decide on their own when the evidence is unambiguous (passed on retry, DNS failure...),
 *  2. go into the LLM prompt as hints when it is not.
 * Patterns are generic reporter/runtime strings, never names from our bench tests.
 */

interface Pattern {
  name: string;
  re: RegExp;
  suggests: Signal['suggests'];
  strength: Confidence;
  detail: string;
}

const PATTERNS: Pattern[] = [
  // --- environment / infrastructure
  { name: 'dns_failure', re: /ERR_NAME_NOT_RESOLVED|ENOTFOUND|getaddrinfo|EAI_AGAIN|UnknownHostException/i, suggests: 'environment', strength: 'high', detail: 'Host name could not be resolved' },
  { name: 'connection_refused', re: /ERR_CONNECTION_REFUSED|ECONNREFUSED|Connection refused|ConnectException/i, suggests: 'environment', strength: 'high', detail: 'Connection refused: the service is not running or not reachable' },
  { name: 'network_unreachable', re: /EHOSTUNREACH|ENETUNREACH|ERR_ADDRESS_UNREACHABLE|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|ECONNRESET|socket hang up/i, suggests: 'environment', strength: 'high', detail: 'Network error between the runner and a service' },
  { name: 'tls_error', re: /ERR_CERT_|CERT_HAS_EXPIRED|self[- ]signed certificate|SSLHandshakeException/i, suggests: 'environment', strength: 'high', detail: 'TLS certificate problem' },
  { name: 'browser_missing', re: /Executable doesn't exist|browserType\.launch|Failed to launch|chrome not reachable|SessionNotCreatedException/i, suggests: 'environment', strength: 'high', detail: 'Browser could not be launched on the runner' },
  { name: 'resource_exhausted', re: /ENOSPC|No space left on device|JavaScript heap out of memory|OutOfMemoryError|ENOMEM/i, suggests: 'environment', strength: 'high', detail: 'Runner ran out of disk or memory' },
  { name: 'upstream_5xx', re: /\b(502|503|504)\b[^\n]{0,40}(Bad Gateway|Service Unavailable|Gateway Time-?out)|Received:\s*(502|503|504)\b|status(Code)?[^\n]{0,15}\b(502|503|504)\b/i, suggests: 'environment', strength: 'medium', detail: 'An upstream service answered 502/503/504' },
  { name: 'navigation_timeout', re: /page\.goto: Timeout|navigat\w* .*Timeout \d+ms exceeded|Timeout \d+ms exceeded[^\n]*navigat/i, suggests: 'environment', strength: 'medium', detail: 'Page load timed out' },
  { name: 'request_timeout', re: /apiRequestContext\.\w+: (Request timed out|Timeout)|Request timed out after/i, suggests: 'environment', strength: 'medium', detail: 'HTTP request timed out' },

  // --- test code
  { name: 'strict_mode_violation', re: /strict mode violation/i, suggests: 'test_code', strength: 'high', detail: 'Locator matched more than one element' },
  { name: 'invalid_selector', re: /is not a valid selector|Unknown engine|InvalidSelectorException|Unexpected token .* while parsing (css )?selector/i, suggests: 'test_code', strength: 'high', detail: 'Selector syntax is invalid' },

  // --- assertion mismatch: the app gave a different value. Real bug or wrong expectation.
  { name: 'assertion_mismatch', re: /Expected[^\n]*:[\s\S]{0,400}Received|AssertionError|expected [^\n]+ (to|but) [^\n]+|ComparisonFailure|assert .* ==/i, suggests: 'real_bug', strength: 'low', detail: 'Assertion compared an actual value against an expected one' },
];

const CODE_ERROR = /^(TypeError|ReferenceError|SyntaxError|RangeError)\b|\b(TypeError|ReferenceError|SyntaxError): /m;
const TEST_FILE = /(\.(spec|test|e2e|cy)\.[cm]?[jt]sx?|[/\\](tests?|e2e|cypress|__tests__)[/\\]|Test\.java|_test\.py|test_\w+\.py)/i;

function topFrameFile(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  for (const line of stack.split('\n')) {
    const m = line.match(/at .*?\(?((?:[A-Za-z]:)?[^():\s]+):\d+:\d+\)?/);
    if (m && !/node_modules|node:internal|playwright-core/.test(m[1]!)) return m[1];
  }
  return undefined;
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

const NOT_FOUND = /element\(s\) not found|NoSuchElementException|Unable to locate element|Expected to find element|never found it/i;
const WAITING = /Timeout \d+ms exceeded[\s\S]*waiting for (locator|getBy)/i;
const RESOLVED = /locator resolved to|unexpected value/i;
/** Value read once (no auto-retry), then asserted: a classic race with async rendering. */
const NON_RETRYING_READ = /(const|let|var)\s+(\w+)\s*=\s*await\s+[^;\n]*\.(textContent|innerText|innerHTML|inputValue|getAttribute|count|isVisible|isChecked|isEnabled)\(\)[\s\S]{0,300}expect\(\s*\2\s*\)/;

export function extractSignals(f: TestFailure, change?: ChangeContext, source?: string): Signal[] {
  const out: Signal[] = [];
  const haystack = [f.error.message, f.error.stack, ...f.attempts.map((a) => a.error?.message)].filter(Boolean).join('\n');

  if (NOT_FOUND.test(haystack) || (WAITING.test(haystack) && !RESOLVED.test(haystack))) {
    out.push({ name: 'element_not_found', suggests: 'test_code', strength: 'low', detail: 'Element never appeared: broken selector, or the app no longer renders it' });
  }
  if (source && NON_RETRYING_READ.test(source) && /toBe|toEqual|toContain|toMatch|toBeTruthy/.test(f.error.message)) {
    out.push({ name: 'non_retrying_read', suggests: 'flaky', strength: 'medium', detail: 'Test reads a value once (no auto-retry) and then asserts on it, which races with async rendering' });
  }

  if (f.outcome === 'flaky') {
    const n = f.attempts.filter((a) => a.status !== 'passed').length;
    out.push({ name: 'passed_on_retry', suggests: 'flaky', strength: 'high', detail: `Failed ${n} time(s), then passed on retry with no code change` });
  } else if (f.attempts.length > 1) {
    const msgs = new Set(f.attempts.map((a) => (a.error?.message ?? '').split('\n')[0]));
    out.push({
      name: msgs.size > 1 ? 'failed_differently_each_retry' : 'failed_same_every_retry',
      suggests: msgs.size > 1 ? 'flaky' : 'real_bug',
      strength: 'low',
      detail: msgs.size > 1
        ? `Failed on all ${f.attempts.length} attempts but with different errors`
        : `Failed the same way on all ${f.attempts.length} attempts (deterministic)`,
    });
  }

  for (const p of PATTERNS) {
    if (p.re.test(haystack)) out.push({ name: p.name, suggests: p.suggests, strength: p.strength, detail: p.detail });
  }

  // A JS runtime error thrown from the test file itself is a bug in the test.
  const top = topFrameFile(f.error.stack) ?? f.error.location?.file;
  if (CODE_ERROR.test(f.error.message) && top && TEST_FILE.test(top)) {
    out.push({ name: 'runtime_error_in_test', suggests: 'test_code', strength: 'high', detail: `Runtime error thrown inside test code (${top.split(/[/\\]/).pop()})` });
  }

  // What the PR touched is the best tie-breaker between "app regressed" and "test is wrong".
  if (change && change.files.length) {
    const files = change.files.map((c) => norm(c.path));
    const testFile = f.file ? norm(f.file) : undefined;
    const touchedThisTest = !!testFile && files.some((p) => p.endsWith(testFile) || testFile.endsWith(p));
    const touchedTests = files.filter((p) => TEST_FILE.test(p));
    const touchedApp = files.filter((p) => !TEST_FILE.test(p) && !/\.(md|txt|ya?ml)$/i.test(p));
    if (touchedThisTest && touchedApp.length === 0) {
      out.push({ name: 'pr_changed_only_tests', suggests: 'test_code', strength: 'medium', detail: 'This PR changed the failing test file and no app code' });
    } else if (!touchedThisTest && touchedApp.length > 0 && touchedTests.length === 0) {
      out.push({ name: 'pr_changed_only_app', suggests: 'real_bug', strength: 'medium', detail: `This PR changed app code (${touchedApp.length} file(s)) but no tests` });
    } else if (files.length && touchedApp.every((p) => /(\.github|ci|docker|config|\.env)/i.test(p)) && touchedTests.length === 0) {
      out.push({ name: 'pr_changed_only_ci', suggests: 'environment', strength: 'medium', detail: 'This PR only changed CI/config files' });
    }
  }
  return out;
}

const RANK: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };
/** Precedence when two high signals disagree: an unambiguous test bug beats infra, infra beats flaky. */
const CATEGORY_ORDER = ['test_code', 'environment', 'flaky', 'real_bug'] as const;

export function strongestSignal(signals: Signal[]): Signal | undefined {
  return [...signals].sort(
    (a, b) => RANK[b.strength] - RANK[a.strength] || CATEGORY_ORDER.indexOf(a.suggests) - CATEGORY_ORDER.indexOf(b.suggests),
  )[0];
}
