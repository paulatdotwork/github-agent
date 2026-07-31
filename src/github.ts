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

// Cache the authenticated user's login. GitHub's REST issues endpoint does not
// accept the literal "@me" value for the `assignee` filter (it 422s), so we
// resolve the real login once and reuse it.
let cachedLogin: string | undefined;
async function getViewerLogin(): Promise<string> {
  if (cachedLogin) return cachedLogin;
  const user = await gh('GET', '/user');
  cachedLogin = user.login as string;
  return cachedLogin;
}

export const github = {
  // Lists issues assigned to the authenticated user in `repo`.
  listAssignedIssues: async (repo: string) => {
    const login = await getViewerLogin();
    return gh('GET', `/repos/${repo}/issues?assignee=${encodeURIComponent(login)}&state=open`);
  },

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

  // Close an issue (e.g. after approving & merging its PR).
  closeIssue: (repo: string, n: number) =>
    gh('PATCH', `/repos/${repo}/issues/${n}`, { state: 'closed' }),
};
