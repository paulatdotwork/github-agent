// Renderer logic. Talks to main via window.api (preload bridge).
declare const api: any;

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

const state = { tasks: new Map<number, any>(), activeIssue: null as number | null };

function log(kind: string, text: string) {
  const el = document.createElement('div');
  el.className = `line ${kind}`;
  el.textContent = text;
  ($('#logs') as HTMLElement).appendChild(el);
  ($('#logs') as HTMLElement).scrollTop = ($('#logs') as HTMLElement).scrollHeight;
}

// Tab switching
$('#tab-tasks').addEventListener('click', () => show('tasks'));
$('#tab-settings').addEventListener('click', () => show('settings'));
function show(which: 'tasks' | 'settings') {
  ($('#view-tasks') as HTMLElement).classList.toggle('hidden', which !== 'tasks');
  ($('#view-settings') as HTMLElement).classList.toggle('hidden', which !== 'settings');
  ($('#tab-tasks') as HTMLElement).classList.toggle('active', which === 'tasks');
  ($('#tab-settings') as HTMLElement).classList.toggle('active', which === 'settings');
}

// Settings
async function loadSettings() {
  const c = await api.config.get();
  ($('#cfg-token') as HTMLInputElement).value = c.githubToken ?? '';
  ($('#cfg-repo') as HTMLInputElement).value = c.defaultRepo ?? '';
  ($('#cfg-base') as HTMLInputElement).value = c.llmBaseUrl ?? 'http://127.0.0.1:8080/v1';
  ($('#cfg-model') as HTMLInputElement).value = c.llmModel ?? 'local';
  ($('#cfg-worktree') as HTMLInputElement).value = c.worktreeRoot ?? '';
  ($('#cfg-autopr') as HTMLInputElement).checked = c.autoOpenPr !== false;
}
$('#btn-save').addEventListener('click', async () => {
  await api.config.save({
    githubToken: ($('#cfg-token') as HTMLInputElement).value,
    defaultRepo: ($('#cfg-repo') as HTMLInputElement).value,
    llmBaseUrl: ($('#cfg-base') as HTMLInputElement).value,
    llmModel: ($('#cfg-model') as HTMLInputElement).value,
    worktreeRoot: ($('#cfg-worktree') as HTMLInputElement).value,
    autoOpenPr: ($('#cfg-autopr') as HTMLInputElement).checked,
  });
  ($('#settings-msg') as HTMLElement).textContent = 'Saved.';
  refreshIssues();
});

// Tasks
async function refreshIssues() {
  const status = await api.config.status();
  ($('#status-dot') as HTMLElement).classList.toggle('ok', !!status);
  try {
    const issues = await api.issues.list();
    const tasksEl = $('#tasks') as HTMLElement;
    tasksEl.innerHTML = '';
    for (const it of issues) {
      if ((it as any).pull_request) continue; // skip PRs
      const n = (it as any).number;
      state.tasks.set(n, it);
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = `<h3>#${n} ${(it as any).title}</h3>
        <div class="meta">${(it as any).labels?.map((l: any) => l.name).join(', ') || 'no labels'}</div>
        <div class="actions">
          <button data-act="run" data-n="${n}">Run agent</button>
          <button data-act="approve" data-n="${n}" class="secondary" hidden>Approve</button>
          <button data-act="deny" data-n="${n}" class="secondary" hidden>Deny</button>
        </div>`;
      tasksEl.appendChild(card);
    }
  } catch (e: any) {
    log('err', 'Failed to load issues: ' + e.message);
  }
}
$('#btn-refresh').addEventListener('click', refreshIssues);

document.addEventListener('click', async (ev) => {
  const t = ev.target as HTMLElement;
  if (!t.dataset || !t.dataset.act) return;
  const n = Number(t.dataset.n);
  const act = t.dataset.act;
  if (act === 'run') {
    state.activeIssue = n;
    log('ok', `▶ Starting agent for #${n}`);
    await api.agent.start(n);
  } else if (act === 'approve') {
    const r = await api.agent.approve(n);
    log('ok', `✔ Approved #${n}` + (r.prUrl ? ` → ${r.prUrl}` : ''));
  } else if (act === 'deny') {
    const fb = prompt('What should the agent change?') || 'Please revise.';
    await api.agent.deny(n, fb);
    log('warn', `✖ Denied #${n}: ${fb}`);
  }
});

// Live agent events
api.on('step', (n: number, d: any) => log('', `step ${d.step}: ${String(d.content).slice(0, 200)}`));
api.on('tool', (n: number, d: any) => log('tool', `  → ${d.call}: ${String(d.result).slice(0, 200)}`));
api.on('done', (n: number, d: any) => {
  log('ok', `✓ #${n} done: ${d.summary}` + (d.prUrl ? ` → ${d.prUrl}` : ''));
  const card = document.querySelector(`[data-n="${n}"]`)?.parentElement?.parentElement;
  card?.querySelector('[data-act="approve"]')?.removeAttribute('hidden');
  card?.querySelector('[data-act="deny"]')?.removeAttribute('hidden');
});
api.on('need_approval', (n: number, d: any) => {
  if (d.prUrl) state.tasks.get(n)._prUrl = d.prUrl;
  const link = d.prUrl ? ` → ${d.prUrl}` : '';
  log('warn', `⏳ #${n} awaiting approval: ${d.question ?? 'PR ready'}${link}`);
});
api.on('error', (n: number, d: any) => log('err', `✗ #${n} error: ${d.message}`));

// Boot
loadSettings().then(refreshIssues);
