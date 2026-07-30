// Sandboxed worktree: clones the repo into a per-task dir and creates an isolated branch.
// The agent only ever edits files inside this dir. Your main checkout is untouched.
// Commits and pushes happen via the local git CLI (multi-file, real diffs).
import { execSync, execFileSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { getConfig } from './config';

export class Worktree {
  dir: string;
  branch: string;

  constructor(repo: string, issueNumber: number) {
    const { worktreeRoot } = getConfig();
    const slug = repo.replace('/', '_');
    this.dir = join(worktreeRoot, `${slug}_issue${issueNumber}`);
    this.branch = `agent/issue-${issueNumber}`;
    if (!existsSync(worktreeRoot)) mkdirSync(worktreeRoot, { recursive: true });
  }

  async init(): Promise<void> {
    const { defaultRepo, githubToken } = getConfig();
    if (!existsSync(this.dir)) {
      // Clone over HTTPS using the PAT so private repos work; shallow for speed.
      const authUrl = `https://${encodeURIComponent(githubToken)}@github.com/${defaultRepo}.git`;
      execSync(`git clone --depth 1 "${authUrl}" "${this.dir}"`, { stdio: 'inherit' });
    }
    // Ensure a local identity exists so commits don't fail.
    this.ensureGitIdentity();
    // Reset to a fresh branch off origin/main.
    try {
      execSync(`git -C "${this.dir}" fetch origin`, { stdio: 'pipe' });
    } catch { /* offline fallback */ }
    execSync(
      `git -C "${this.dir}" checkout -B "${this.branch}" origin/main || git -C "${this.dir}" checkout -B "${this.branch}"`,
      { stdio: 'pipe' },
    );
  }

  private ensureGitIdentity(): void {
    const name = this.git('user.name') || 'GitHub Agent';
    const email = this.git('user.email') || 'github-agent@local';
    execSync(`git -C "${this.dir}" config user.name "${name}"`, { stdio: 'pipe' });
    execSync(`git -C "${this.dir}" config user.email "${email}"`, { stdio: 'pipe' });
  }

  private git(key: string): string {
    try {
      return execSync(`git config --global ${key}`, { encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  }

  listFiles(rel = '.'): string[] {
    const out = execSync(`git -C "${this.dir}" ls-files "${rel}" | head -200`, { encoding: 'utf8' });
    return out.split('\n').filter(Boolean);
  }

  readFile(rel: string): string {
    return execFileSync('cat', [join(this.dir, rel)]).toString('utf8');
  }

  writeFile(rel: string, content: string): void {
    const full = join(this.dir, rel);
    mkdirSync(join(this.dir, require('path').dirname(rel)), { recursive: true });
    writeFileSync(full, content);
  }

  search(pattern: string, fileGlob = ''): string[] {
    const out = execSync(
      `git -C "${this.dir}" grep -n --threads 4 -E "${pattern}" ${fileGlob} | head -50`,
      { encoding: 'utf8' },
    );
    return out.split('\n').filter(Boolean);
  }

  run(cmd: string): { stdout: string; exit: number } {
    try {
      const stdout = execSync(cmd, { cwd: this.dir, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
      return { stdout, exit: 0 };
    } catch (e: any) {
      return { stdout: e.stdout?.toString() ?? '', exit: e.status ?? 1 };
    }
  }

  // Stage everything, commit with the given message. Returns the new commit sha or '' if nothing to commit.
  commitAll(message: string): string {
    execSync(`git -C "${this.dir}" add -A`, { stdio: 'pipe' });
    const status = execSync(`git -C "${this.dir}" status --porcelain`, { encoding: 'utf8' }).trim();
    if (!status) return '';
    execSync(`git -C "${this.dir}" commit -m "${message.replace(/"/g, '\\"')}"`, { stdio: 'pipe' });
    return this.currentSha();
  }

  // Push the agent branch to origin (creates remote tracking branch).
  push(): { ok: boolean; detail: string } {
    try {
      execSync(`git -C "${this.dir}" push origin "${this.branch}" --force-with-lease`, { stdio: 'inherit' });
      return { ok: true, detail: 'pushed' };
    } catch (e: any) {
      return { ok: false, detail: e.stdout?.toString() ?? e.message ?? 'push failed' };
    }
  }

  currentSha(): string {
    try {
      return execSync(`git -C "${this.dir}" rev-parse HEAD`, { encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  }

  diff(): string {
    return execSync(`git -C "${this.dir}" diff origin/main...HEAD --stat`, { encoding: 'utf8' }).trim();
  }

  status(): string {
    return execSync(`git -C "${this.dir}" status --short`, { encoding: 'utf8' }).trim();
  }
}
