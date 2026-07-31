// Central configuration + persistence (stored in userData/config.json).
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

export interface AppConfig {
  githubToken: string;
  defaultRepo: string; // "owner/name"
  llmBaseUrl: string;   // OpenAI-compatible base URL
  llmModel: string;
  worktreeRoot: string; // where sandboxed clones live
  maxAgentSteps: number;
  autoOpenPr: boolean;
  autoWork: boolean;    // auto-start issues found during refresh
  refreshMinutes: number; // issues refresh interval
}

const DEFAULTS: AppConfig = {
  githubToken: '',
  defaultRepo: '',
  llmBaseUrl: 'http://127.0.0.1:8080/v1',
  llmModel: 'local',
  worktreeRoot: join(app.getPath('userData'), 'worktrees'),
  maxAgentSteps: 25,
  autoOpenPr: true,
  autoWork: true,
  refreshMinutes: 30,
};

let cfg: AppConfig = load();

function load(): AppConfig {
  const p = join(app.getPath('userData'), 'config.json');
  if (!existsSync(p)) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    return { ...DEFAULTS, ...raw };
  } catch {
    return { ...DEFAULTS };
  }
}

export function getConfig(): AppConfig { return { ...cfg }; }

export function updateConfig(partial: Partial<AppConfig>): AppConfig {
  cfg = { ...cfg, ...partial };
  writeFileSync(
    join(app.getPath('userData'), 'config.json'),
    JSON.stringify(cfg, null, 2),
  );
  return getConfig();
}

export function isConfigured(): boolean {
  return cfg.githubToken.length > 0 && cfg.defaultRepo.length > 0;
}
