import { app, BrowserWindow, ipcMain, nativeImage, Notification } from 'electron';
import { join } from 'path';
import { getConfig, updateConfig, isConfigured } from './config';
import { github } from './github';
import { Agent } from './agent';

// Injected at build time by @electron-forge/plugin-vite (dev server URL in dev,
// undefined in production). Declared here so TypeScript recognizes it.
declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;

let win: BrowserWindow | null = null;
const agents = new Map<number, Agent>();

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Vite plugin injects MAIN_WINDOW_VITE_DEV_SERVER_URL in dev (HMR server)
  // and leaves it undefined in production, where the renderer is built to
  // .vite/renderer/<name>/index.html alongside the main bundle.
  if (typeof MAIN_WINDOW_VITE_DEV_SERVER_URL !== 'undefined' && MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(join(__dirname, '..', 'renderer', 'main_window', 'index.html'));
  }
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// ---- IPC surface ----
ipcMain.handle('config:get', () => getConfig());
ipcMain.handle('config:save', (_e, partial) => updateConfig(partial));
ipcMain.handle('config:status', () => isConfigured());

ipcMain.handle('issues:list', async () => {
  const { defaultRepo } = getConfig();
  return github.listAssignedIssues(defaultRepo);
});

ipcMain.handle('agent:start', async (_e, issueNumber: number) => {
  const { defaultRepo } = getConfig();
  const agent = new Agent(defaultRepo, issueNumber);
  agents.set(issueNumber, agent);
  agent.on('step', (d: any) => win?.webContents.send('agent:step', issueNumber, d));
  agent.on('tool', (d: any) => win?.webContents.send('agent:tool', issueNumber, d));
  agent.on('done', (d: any) => win?.webContents.send('agent:done', issueNumber, d));
  agent.on('need_approval', (d: any) => {
    win?.webContents.send('agent:need_approval', issueNumber, d);
    const body = d.prUrl ? `PR ready: ${d.prUrl}` : (d.question ?? 'A pull request is ready for your approval.');
    new Notification({ title: `Task #${issueNumber} needs review`, body }).show();
  });
  agent.on('error', (err: Error) => win?.webContents.send('agent:error', issueNumber, { message: err.message }));
  agent.run();
  return { started: true };
});

// Approve: commit+push any final work, find the agent's open PR, approve review,
// squash-merge, then close the issue.
ipcMain.handle('agent:approve', async (_e, issueNumber: number) => {
  const { defaultRepo } = getConfig();
  const agent = agents.get(issueNumber);
  if (agent) {
    const push = agent.commitAndPush();
    if (!push.ok) {
      await github.comment(defaultRepo, issueNumber, `Approved, but final push failed: ${push.detail}`);
      return { approved: false, error: push.detail };
    }
  }
  const head = `agent/issue-${issueNumber}`;
  const prs = await github.findPrByHead(defaultRepo, head);
  const pr = Array.isArray(prs) ? prs[0] : null;
  if (pr) {
    await github.addReview(defaultRepo, pr.number, 'APPROVE', 'Approved by user via GitHub Agent.');
    await github.mergePr(defaultRepo, pr.number, 'squash').catch(() => {});
    await github.comment(defaultRepo, issueNumber, 'Approved, merged, and closing via GitHub Agent.');
    await github.closeIssue(defaultRepo, issueNumber);
    return { approved: true, prUrl: pr.html_url };
  }
  await github.comment(defaultRepo, issueNumber, 'Approved by user via GitHub Agent (no PR found to merge).');
  await github.closeIssue(defaultRepo, issueNumber);
  return { approved: true, prUrl: null };
});

ipcMain.handle('agent:deny', async (_e, issueNumber: number, feedback: string) => {
  const { defaultRepo } = getConfig();
  await github.comment(defaultRepo, issueNumber, `Changes requested by user: ${feedback}`);
  return { denied: true };
});

// Expose a tiny icon so the app has a dock icon on macOS.
try { app.dock?.setIcon(nativeImage.createEmpty()); } catch {}
