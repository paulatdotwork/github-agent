import { app, BrowserWindow, ipcMain, nativeImage, Notification } from 'electron';
import { join } from 'path';
import { getConfig, updateConfig, isConfigured } from './config';
import { github } from './github';
import { Agent } from './agent';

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
  win.loadFile(join(__dirname, '..', 'src', 'renderer', 'index.html'));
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

// Approve: find the agent's open PR for this issue, approve review, then merge.
ipcMain.handle('agent:approve', async (_e, issueNumber: number) => {
  const { defaultRepo } = getConfig();
  const head = `agent/issue-${issueNumber}`;
  const prs = await github.findPrByHead(defaultRepo, head);
  const pr = Array.isArray(prs) ? prs[0] : null;
  if (pr) {
    await github.addReview(defaultRepo, pr.number, 'APPROVE', 'Approved by user via GitHub Agent.');
    await github.mergePr(defaultRepo, pr.number, 'squash').catch(() => {});
    await github.comment(defaultRepo, issueNumber, 'Approved and merged via GitHub Agent.');
    return { approved: true, prUrl: pr.html_url };
  }
  await github.comment(defaultRepo, issueNumber, 'Approved by user via GitHub Agent (no PR found to merge).');
  return { approved: true, prUrl: null };
});

ipcMain.handle('agent:deny', async (_e, issueNumber: number, feedback: string) => {
  const { defaultRepo } = getConfig();
  await github.comment(defaultRepo, issueNumber, `Changes requested by user: ${feedback}`);
  return { denied: true };
});

// Expose a tiny icon so the app has a dock icon on macOS.
try { app.dock?.setIcon(nativeImage.createEmpty()); } catch {}
