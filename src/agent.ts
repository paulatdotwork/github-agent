// The autonomous agent loop. ReAct over a local LLM with a tool set, operating in a Worktree.
// Emits events: 'step', 'tool', 'done', 'need_approval', 'error'.
import { EventEmitter } from 'events';
import { chat, systemMessage, ChatMessage, ToolDef } from './llm';
import { github } from './github';
import { Worktree } from './worktree';
import { getConfig } from './config';

export type AgentEvents = 'step' | 'tool' | 'done' | 'need_approval' | 'error';

const TOOLS: ToolDef[] = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List tracked files under a path (defaults to repo root).',
      parameters: { type: 'object', properties: { path: { type: 'string', default: '.' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file from the worktree by relative path.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Search file contents with an extended regex; returns matching file:line lines.',
      parameters: { type: 'object', properties: { pattern: { type: 'string' }, glob: { type: 'string', default: '' } }, required: ['pattern'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Create or fully overwrite a file with given content.',
      parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_tests',
      description: 'Run a shell command in the worktree (e.g. npm test). Returns stdout + exit code.',
      parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'git_commit',
      description: 'Stage all changes and create a git commit with the given message. Returns the commit sha, or empty string if there was nothing to commit.',
      parameters: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_pr',
      description: 'Commit any remaining changes, push the branch to origin, and open a pull request. Call exactly once when finished.',
      parameters: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_user',
      description: 'Ask the human a clarifying question. Use sparingly.',
      parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
    },
  },
];

export class Agent extends EventEmitter {
  private wt: Worktree;
  private repo: string;
  private issue: number;
  private messages: ChatMessage[] = [];

  constructor(repo: string, issueNumber: number) {
    super();
    this.repo = repo;
    this.issue = issueNumber;
    this.wt = new Worktree(repo, issueNumber);
  }

  // Final commit + push of the worktree (idempotent). Used at approval time to
  // guarantee the branch reflects the latest work before merge.
  commitAndPush(): { ok: boolean; detail: string } {
    this.wt.commitAll(`agent: resolve #${this.issue}`);
    return this.wt.push();
  }

  async run(): Promise<void> {
    try {
      await this.wt.init();
      const issue = await github.getIssue(this.repo, this.issue);
      this.messages = [systemMessage()];
      this.messages.push({
        role: 'user',
        content: `Issue #${this.issue}: ${issue.title}\n\n${issue.body ?? ''}\n\nResolve it in the worktree. Investigate, edit, verify, then open a PR.`,
      });

      const { maxAgentSteps } = getConfig();
      for (let step = 0; step < maxAgentSteps; step++) {
        const reply = await chat(this.messages, TOOLS);
        this.messages.push(reply);
        this.emit('step', { step, content: reply.content });

        const calls = reply.tool_calls ?? [];
        if (calls.length === 0) {
          // Model finished without a tool — likely a final summary. Treat as done.
          this.emit('done', { summary: reply.content });
          return;
        }

        for (const call of calls) {
          const result = await this.execute(call);
          this.emit('tool', { call: call.function.name, result });
          this.messages.push({ role: 'tool', name: call.function.name, content: result });
          if (call.function.name === 'open_pr') {
            // result contains "PR opened: <url>" or "PR draft ready on branch ...".
            const urlMatch = /PR opened: (\S+)/.exec(result);
            this.emit('need_approval', {
              prMeta: JSON.parse(call.function.arguments),
              branch: this.wt.branch,
              prUrl: urlMatch ? urlMatch[1] : null,
            });
            this.emit('done', { summary: 'Opened PR, awaiting approval.', prUrl: urlMatch ? urlMatch[1] : null });
            return;
          }
          if (call.function.name === 'ask_user') {
            const q = JSON.parse(call.function.arguments).question;
            this.emit('need_approval', { question: q });
            return;
          }
        }
      }
      this.emit('error', new Error('Agent exceeded max steps without finishing.'));
    } catch (e: any) {
      this.emit('error', e);
    }
  }

  private async execute(call: any): Promise<string> {
    const { name, arguments: argsRaw } = call.function;
    let args: any = {};
    try { args = JSON.parse(argsRaw || '{}'); } catch { args = {}; }
    try {
      switch (name) {
        case 'list_files': return JSON.stringify(this.wt.listFiles(args.path ?? '.'), null, 0);
        case 'read_file': return this.wt.readFile(args.path);
        case 'search_code': return this.wt.search(args.pattern, args.glob ?? '').join('\n') || '(no matches)';
        case 'edit_file': this.wt.writeFile(args.path, args.content); return `wrote ${args.path}`;
        case 'git_commit': {
          const sha = this.wt.commitAll(args.message ?? 'agent: checkpoint');
          return sha ? `committed ${sha}` : 'nothing to commit';
        }
        case 'run_tests': { const r = this.wt.run(args.command); return `exit=${r.exit}\n${r.stdout.slice(0, 4000)}`; }
        case 'open_pr': {
          const m = JSON.parse(args ? JSON.stringify(args) : '{}');
          const sha = this.wt.commitAll(`agent: resolve #${this.issue}`);
          const push = this.wt.push();
          if (!push.ok) return `commit ${sha} created, but push failed: ${push.detail}`;
          if (getConfig().autoOpenPr) {
            const pr = await github.openPr(this.repo, m.title, this.wt.branch, 'main', m.body);
            return `PR opened: ${pr.html_url}`;
          }
          return `PR draft ready on branch ${this.wt.branch} (sha ${sha})`;
        }
        case 'ask_user': return 'User will be prompted.';
        default: return `unknown tool ${name}`;
      }
    } catch (e: any) {
      return `error: ${e.message}`;
    }
  }
}
