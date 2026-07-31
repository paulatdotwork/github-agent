// Preload: secure bridge between renderer and main (contextIsolation on).
import { contextBridge, ipcRenderer } from 'electron';

const api = {
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    save: (p: any) => ipcRenderer.invoke('config:save', p),
    status: () => ipcRenderer.invoke('config:status'),
  },
  issues: { list: () => ipcRenderer.invoke('issues:list') },
  agent: {
    start: (n: number) => ipcRenderer.invoke('agent:start', n),
    approve: (n: number, url: string) => ipcRenderer.invoke('agent:approve', n, url),
    deny: (n: number, feedback: string) => ipcRenderer.invoke('agent:deny', n, feedback),
  },
  on: (channel: string, cb: (...args: any[]) => void) => {
    const map: Record<string, string> = {
      step: 'agent:step',
      tool: 'agent:tool',
      done: 'agent:done',
      need_approval: 'agent:need_approval',
      error: 'agent:error',
    };
    const ch = map[channel];
    if (ch) ipcRenderer.on(ch, (_e: any, ...a: any[]) => cb(...a));
  },
};

contextBridge.exposeInMainWorld('api', api);
