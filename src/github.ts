import { readFileSync } from 'node:fs';
import type { ChangeContext } from './schema.ts';
import { MARKER } from './comment.ts';

/** Minimal GitHub REST client: fetch only, no Octokit. */
export class GitHub {
  constructor(
    private token: string,
    private repo: string, // owner/name
    private api = process.env.GITHUB_API_URL || 'https://api.github.com',
  ) {}

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.api}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'enableedge-pr-triage',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async changedFiles(pr: number): Promise<ChangeContext> {
    const files: { path: string; patch?: string }[] = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await this.req<{ filename: string; patch?: string }[]>(
        'GET', `/repos/${this.repo}/pulls/${pr}/files?per_page=100&page=${page}`,
      );
      files.push(...batch.map((f) => ({ path: f.filename, patch: f.patch })));
      if (batch.length < 100) break;
    }
    return { files };
  }

  /** Create or update our single comment, so re-runs never stack comments. */
  async upsertComment(pr: number, body: string): Promise<string> {
    for (let page = 1; page <= 10; page++) {
      const comments = await this.req<{ id: number; body?: string; html_url: string }[]>(
        'GET', `/repos/${this.repo}/issues/${pr}/comments?per_page=100&page=${page}`,
      );
      const mine = comments.find((c) => c.body?.startsWith(MARKER));
      if (mine) {
        const r = await this.req<{ html_url: string }>('PATCH', `/repos/${this.repo}/issues/comments/${mine.id}`, { body });
        return r.html_url;
      }
      if (comments.length < 100) break;
    }
    const r = await this.req<{ html_url: string }>('POST', `/repos/${this.repo}/issues/${pr}/comments`, { body });
    return r.html_url;
  }
}

/** PR number from the Actions event payload (pull_request or workflow_run). */
export function prNumberFromEvent(): number | undefined {
  const p = process.env.GITHUB_EVENT_PATH;
  if (!p) return undefined;
  try {
    const ev = JSON.parse(readFileSync(p, 'utf8')) as {
      pull_request?: { number: number };
      number?: number;
      workflow_run?: { pull_requests?: { number: number }[] };
    };
    return ev.pull_request?.number ?? ev.workflow_run?.pull_requests?.[0]?.number ?? ev.number;
  } catch {
    return undefined;
  }
}
