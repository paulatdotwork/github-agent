// Minimal GitHub REST client (PAT). Issues, comments, PRs, reviews, merge.
// File changes are committed/pushed via the local git CLI in Worktree; this client
// only handles the GitHub API surface (issues, PRs, reviews, merge).
import { getConfig } from './config';

const API = 'https://api.github.com';

function authHeaders() {
  const { githubToken } = getConfig();
  return {
    Authorization: `token ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'github-agent-desktop',
  };
}

export async function gh(method: string, path: string, body?: any) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: authHeaders(),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`GitHub ${method} ${path} -> ${res.status}: ${await res.text()}`);
  }
  const t = res.headers.get('content-type') ?? '';
  return t.includes('application/json') ? res.json() : res.text();
}

export const github = {
  listAssignedIssues: (repo: string, assignee = '@me') =>
    gh('GET', `/repos/${repo}/issues?assignee=${encodeURIComponent(assignee)}&state=open`),

  getIssue: (repo: string, n: number) =>
    gh('GET', `/repos/${repo}/issues/${n}`),

  comment: (repo: string, n: number, body: string) =>
    gh('POST', `/repos/${repo}/issues/${n}/comments`, { body }),

  // Find a PR whose head branch matches ours (agent/issue-N).
  findPrByHead: (repo: string, headBranch: string) =>
    gh('GET', `/repos/${repo}/pulls?state=open&head=${encodeURIComponent(headBranch)}`),

  mergePr: (repo: string, prNumber: number, method = 'squash') =>
    gh('PUT', `/repos/${repo}/pulls/${prNumber}/merge`, { merge_method: method }),

  addReview: (repo: string, prNumber: number, event: 'APPROVE' | 'REQUEST_CHANGES', body = '') =>
    gh('POST', `/repos/${repo}/pulls/${prNumber}/reviews`, { event, body }),

  openPr: (repo: string, title: string, head: string, base: string, body: string) =>
    gh('POST', `/repos/${repo}/pulls`, { title, head, base, body }),
};
