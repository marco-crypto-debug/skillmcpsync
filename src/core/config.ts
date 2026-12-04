import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ToolConfig } from './types.js';
import { parseJsonSafe, stringifyJson } from '../utils/json.js';

export function getConfigDir(): string {
  const xdgConfig = process.env.XDG_CONFIG_HOME;
  if (xdgConfig) {
    return path.join(xdgConfig, 'skillmcpsync');
  }
  return path.join(os.homedir(), '.config', 'skillmcpsync');
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json');
}

export function getDefaultVaultPath(): string {
  return path.join(os.homedir(), 'AgentHub');
}

export function getDefaultEnvPath(): string {
  return path.join(getConfigDir(), '.env');
}

/**
 * Suggested location for the centralized memory root. This is only a hint for
 * the folder picker; it is never applied automatically because the user must
 * explicitly choose the main folder on first use.
 */
export function getSuggestedMemoryRoot(): string {
  return path.join(os.homedir(), 'AgentHub', 'memories');
}

/**
 * Returns the configured centralized memory root, or undefined when the user
 * has not chosen one yet.
 */
export function getMemoryRootPath(): string | undefined {
  const configured = loadConfig().memoryRootPath;
  if (!configured || typeof configured !== 'string' || !configured.trim()) {
    return undefined;
  }
  return path.resolve(configured.trim());
}

/**
 * Persists the user-selected memory root. Creates the directory if needed.
 */
export function setMemoryRootPath(memoryRootPath: string): string {
  const resolved = path.resolve(memoryRootPath.trim());
  if (!resolved) {
    throw new Error('Memory root path must not be empty');
  }
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, { recursive: true });
  }
  const config = loadConfig();
  config.memoryRootPath = resolved;
  saveConfig(config);
  return resolved;
}

export function getDefaultConfig(): ToolConfig {
  return {
    vaultPath: getDefaultVaultPath(),
    branch: 'main',
    enabledAgents: ['opencode', 'antigravity', 'claude_desktop', 'claude_code', 'cursor', 'windsurf'],
    autoBackup: true,
    envFile: getDefaultEnvPath(),
  };
}

export function ensureConfigDirs(): void {
  const dir = getConfigDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadConfig(): ToolConfig {
  ensureConfigDirs();
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    const defaults = getDefaultConfig();
    saveConfig(defaults);
    return defaults;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = parseJsonSafe<Partial<ToolConfig>>(raw, {});
    return {
      ...getDefaultConfig(),
      ...parsed,
    };
  } catch {
    return getDefaultConfig();
  }
}

export function saveConfig(config: ToolConfig): void {
  ensureConfigDirs();
  const configPath = getConfigPath();
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, stringifyJson(config), 'utf8');
    fs.renameSync(tmpPath, configPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}
