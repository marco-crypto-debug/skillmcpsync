import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, getMemoryRootPath, setMemoryRootPath, getSuggestedMemoryRoot } from '../core/config.js';
import { VaultManager } from '../core/vault.js';
import {
  AccessControl,
  SharedMemoryPool,
  Blackboard,
  AgentMemorySession,
} from '../core/memory.js';
import { Permission, ConflictStrategy } from '../core/types.js';
import {
  ProjectMemoryManager,
  MemoryRootManager,
  getProjectAgentDirective,
  resolveProjectMemoryDir,
  ensureProjectMemoryStore,
} from '../core/project_memory.js';
import { logger } from '../utils/logger.js';
import pc from 'picocolors';

export interface MemoryListOptions {
  vault?: string;
  project?: string;
  namespace?: string;
}

export interface MemoryReadOptions {
  vault?: string;
  project?: string;
  agent?: string;
}

export interface MemoryWriteOptions {
  vault?: string;
  project?: string;
  agent?: string;
  strategy?: ConflictStrategy;
  version?: string;
}

export interface MemoryScratchpadOptions {
  vault?: string;
  project?: string;
  think?: string;
  clear?: boolean;
}

export interface MemoryAclOptions {
  vault?: string;
  project?: string;
  grant?: boolean;
  agent?: string;
  namespace?: string;
  perm?: Permission;
}

function getMemoryContext(vaultPathOpt?: string, projectPathOpt?: string) {
  const config = loadConfig();
  const vaultPath = vaultPathOpt || config.vaultPath;
  const globalMemoryDir = path.join(vaultPath, 'memory');

  // When a memory root is configured, ALL memory for the current project lives
  // in one folder: <root>/<project>/{AGENT_MEMORY.md, shared-memory.json, ...}.
  const projectMemoryDir = resolveProjectMemoryDir(projectPathOpt);
  if (projectMemoryDir) {
    ensureProjectMemoryStore(projectPathOpt || process.cwd(), globalMemoryDir);
  }

  const vault = new VaultManager(
    vaultPath,
    projectMemoryDir ? { memoryDir: projectMemoryDir } : {}
  );
  vault.ensureStructure();

  const rawAcl = vault.readAccessControl();
  const acl = Object.keys(rawAcl).length > 0
    ? new AccessControl(rawAcl)
    : AccessControl.createDefaultTeamACL();

  const memData = vault.readSharedMemory();
  const pool = new SharedMemoryPool(acl, 'last_write_wins', memData);
  const blackboard = new Blackboard(pool);

  return { vault, acl, pool, blackboard, memoryDir: vault.getMemoryDir(), projectMemoryDir };
}

export function memoryListCommand(options: MemoryListOptions): void {
  const { pool } = getMemoryContext(options.vault, options.project);
  const allEntries = pool.getAllEntries();
  const namespaces = pool.listNamespaces();

  logger.header(`Multi-Agent Shared Memory (${Object.keys(allEntries).length} entries)`);

  if (namespaces.length === 0) {
    logger.info('Shared memory pool is currently empty.');
    console.log(pc.dim('Use `skillmcpsync memory write <namespace> <key> <value>` to post findings.'));
    return;
  }

  const targetNamespaces = options.namespace
    ? namespaces.filter((n) => n === options.namespace)
    : namespaces;

  for (const ns of targetNamespaces) {
    const entries = Object.values(allEntries).filter((e) => e.namespace === ns);
    console.log(`\n${pc.bold(pc.cyan(`[namespace: ${ns}/]`))} (${entries.length} entries)`);

    for (const e of entries) {
      const authorBadge = pc.magenta(`@${e.author}`);
      const verBadge = pc.yellow(`v${e.version}`);
      const dateStr = pc.dim(new Date(e.timestamp).toLocaleTimeString());
      console.log(`  • ${pc.bold(e.key)} ${verBadge} by ${authorBadge} (${dateStr})`);

      const preview = e.value.length > 90 ? `${e.value.slice(0, 87)}...` : e.value;
      console.log(`    ${pc.dim(preview.replace(/\n/g, ' '))}`);
    }
  }

  logger.divider();
}

export function memoryReadCommand(
  namespace: string,
  key: string | undefined,
  options: MemoryReadOptions
): void {
  const { pool } = getMemoryContext(options.vault, options.project);
  const agentId = options.agent || 'reviewer'; // Defaults to reviewer who has broad read access

  try {
    const entries = pool.read(agentId, namespace, key);
    if (entries.length === 0) {
      logger.warn(`No entries found for ${namespace}${key ? `/${key}` : ''}`);
      return;
    }

    logger.header(`Shared Memory: ${namespace}${key ? `/${key}` : ''}`);
    for (const entry of entries) {
      console.log(
        `${pc.bold(entry.namespace + '/' + entry.key)} ` +
        `[v${entry.version} by ${pc.magenta('@' + entry.author)} at ${new Date(entry.timestamp).toISOString()}]`
      );
      console.log(pc.dim('------------------------------------------------------------'));
      console.log(entry.value);
      console.log(pc.dim('------------------------------------------------------------\n'));
    }
  } catch (err: any) {
    logger.error(err.message);
  }
}

export function memoryWriteCommand(
  namespace: string,
  key: string,
  value: string,
  options: MemoryWriteOptions
): void {
  const { vault, pool, blackboard } = getMemoryContext(options.vault, options.project);
  const agentId = options.agent || 'coder';

  let expectedVersion: number | undefined;
  if (options.version !== undefined) {
    const rawVersion = String(options.version).trim();
    const parsedVersion = Number(rawVersion);
    if (!/^\d+$/.test(rawVersion) || !Number.isSafeInteger(parsedVersion)) {
      logger.error(
        `Invalid --version value '${options.version}': expected a non-negative integer.`
      );
      return;
    }
    expectedVersion = parsedVersion;
  }

  const strategy = options.strategy || 'last_write_wins';

  const conflictsBefore = pool.getConflicts().length;

  try {
    const entry = pool.write(agentId, namespace, key, value, {
      expectedVersion,
      strategy,
    });

    // Persist to vault
    vault.writeSharedMemory(pool.exportData());
    vault.writeBlackboard(blackboard.getState());

    logger.success(
      `Wrote [${pc.bold(namespace + '/' + key)}] v${entry.version} by ${pc.magenta('@' + agentId)}`
    );
  } catch (err: any) {
    if (pool.getConflicts().length > conflictsBefore) {
      vault.writeSharedMemory(pool.exportData());
    }
    logger.error(`Write failed: ${err.message}`);
  }
}

export function memoryScratchpadCommand(
  agentId: string,
  options: MemoryScratchpadOptions
): void {
  const { vault, pool } = getMemoryContext(options.vault, options.project);
  const memData = vault.readSharedMemory();
  const scratchpads = memData.scratchpads || {};
  const currentNotes = scratchpads[agentId] || [];
  const session = new AgentMemorySession(agentId, agentId, pool, currentNotes);

  if (options.clear) {
    session.clearScratchpad();
    scratchpads[agentId] = [];
    memData.scratchpads = scratchpads;
    vault.writeSharedMemory(memData);
    logger.success(`Cleared private scratchpad for agent '${agentId}'.`);
    return;
  }

  if (options.think) {
    session.think(options.think);
    scratchpads[agentId] = session.getScratchpad();
    memData.scratchpads = scratchpads;
    vault.writeSharedMemory(memData);
    logger.success(`Added private thought to agent '${agentId}' scratchpad.`);
    return;
  }

  logger.header(`Private Scratchpad: ${agentId}`);
  const notes = session.getScratchpad();
  if (notes.length === 0) {
    logger.info(`Scratchpad is empty for agent '${agentId}'.`);
    console.log(pc.dim(`Add a thought with: skillmcpsync memory scratchpad ${agentId} --think "your thought"`));
    return;
  }

  for (let i = 0; i < notes.length; i++) {
    console.log(`  ${pc.cyan(`[${i + 1}]`)} ${notes[i]}`);
  }
  logger.divider();
  console.log(pc.dim('Note: Scratchpad contents are private to this agent and not visible in shared memory.'));
}

export function memoryBlackboardCommand(options: { vault?: string; project?: string; agent?: string }): void {
  const { blackboard } = getMemoryContext(options.vault, options.project);
  logger.header('Unified Multi-Agent Blackboard');
  console.log(blackboard.getSummary(options.agent));
  logger.divider();
}

export function memoryAssembleCommand(options: {
  vault?: string;
  project?: string;
  agent?: string;
  targetNamespace?: string;
  targetKey?: string;
}): void {
  const { vault, pool, blackboard } = getMemoryContext(options.vault, options.project);
  const agentId = options.agent || 'reviewer';
  const targetNs = options.targetNamespace || 'shared';
  const targetKey = options.targetKey || 'blackboard_solution';

  try {
    const entry = blackboard.postAssembledSolution(agentId, targetNs, targetKey);
    vault.writeSharedMemory(pool.exportData());
    vault.writeBlackboard(blackboard.getState());

    logger.success(
      `Assembled multi-agent solution and posted back to shared memory as [${pc.bold(
        targetNs + '/' + targetKey
      )}] (v${entry.version})`
    );
  } catch (err: any) {
    logger.error(`Assemble failed: ${err.message}`);
  }
}

export function memoryConflictsCommand(options: { vault?: string; project?: string }): void {
  const { pool } = getMemoryContext(options.vault, options.project);
  const conflicts = pool.getConflicts();

  logger.header(`Conflict Resolution Events (${conflicts.length})`);
  if (conflicts.length === 0) {
    logger.info('No conflicts detected in memory pool.');
    return;
  }

  for (const c of conflicts) {
    const statusColor = c.resolution === 'rejected' ? pc.red : pc.green;
    console.log(
      `• [${pc.bold(c.namespace + '/' + c.key)}] ${statusColor(c.resolution.toUpperCase())} ` +
      `via strategy ${pc.cyan(c.strategy)}`
    );
    console.log(
      `  Incoming: @${c.incomingAuthor} (v${c.incomingVersion || '?'}) vs Existing: @${c.existingAuthor} (v${c.existingVersion})`
    );
    if (c.details) {
      console.log(`  ${pc.dim(c.details)}`);
    }
  }
  logger.divider();
}

export function memoryHistoryCommand(options: { vault?: string; project?: string }): void {
  const { pool } = getMemoryContext(options.vault, options.project);
  const history = pool.getHistory();

  logger.header(`Shared Memory Audit Log (${history.length} operations)`);
  if (history.length === 0) {
    logger.info('No operations in history.');
    return;
  }

  for (const item of history.slice(-20)) {
    const date = new Date(item.timestamp).toLocaleTimeString();
    console.log(
      `  [${pc.dim(date)}] ${pc.bold(item.action.toUpperCase())} ${pc.cyan(item.key)} ` +
      `v${item.version || 1} by ${pc.magenta('@' + item.agent)}${item.detail ? ` (${pc.dim(item.detail)})` : ''}`
    );
  }
  logger.divider();
}

export function memoryAclCommand(options: MemoryAclOptions): void {
  const { vault, acl } = getMemoryContext(options.vault, options.project);

  if (options.grant && options.agent && options.namespace && options.perm) {
    acl.grant(options.agent, options.namespace, options.perm);
    vault.writeAccessControl(acl.getAllPermissions());
    logger.success(
      `Granted ${pc.bold(options.perm)} to ${pc.magenta('@' + options.agent)} on namespace '${pc.cyan(
        options.namespace
      )}'`
    );
    return;
  }

  logger.header('Access Control Layer Permissions');
  console.log(acl.describe());
  logger.divider();
}

export function memoryExportMarkdownCommand(
  outputPath?: string,
  options: { vault?: string; project?: string } = {}
): void {
  const { vault, pool, blackboard } = getMemoryContext(options.vault, options.project);
  const memData = vault.readSharedMemory();
  const servers = vault.readMcpServers();
  const skills = vault.readSkills();

  const report = blackboard.generateMarkdownReport({
    scratchpads: memData.scratchpads,
    mcpServers: Object.keys(servers),
    skills: skills.map((s) => s.name),
  });

  const target = outputPath || path.join(vault.getPath(), 'MEMORY.md');
  const dir = path.dirname(path.resolve(target));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(target, report, 'utf8');

  logger.success(`Exported complete memory to Markdown file: ${pc.bold(pc.cyan(target))}`);
  console.log(pc.dim(`Includes ${Object.keys(pool.getAllEntries()).length} shared entries, blackboard state & agent scratchpads.`));
}

/**
 * Returns the configured centralized memory root or prints an actionable error
 * and returns undefined. The user must explicitly choose the main folder first.
 */
function requireMemoryRoot(): string | undefined {
  const root = getMemoryRootPath();
  if (!root) {
    logger.error('尚未選擇記憶主資料夾 (No memory root selected).');
    console.log(
      pc.yellow('請先選擇一個主資料夾，之後每個專案會在裡面建立以專案名稱命名的子資料夾：')
    );
    console.log(pc.cyan(`  skillmcpsync memory root set "${getSuggestedMemoryRoot()}"`));
    console.log(pc.dim('或執行 `skillmcpsync memory root set <你的資料夾路徑>`。'));
    return undefined;
  }
  return root;
}

/**
 * `memory root` — show the current centralized memory root and project count.
 * `memory root set <path>` — choose/change the main folder.
 */
export function memoryRootCommand(options: { path?: string } = {}): void {
  if (options.path) {
    const resolved = setMemoryRootPath(options.path);
    logger.success(`已設定記憶主資料夾 (Memory root): ${pc.bold(pc.cyan(resolved))}`);
    console.log(pc.dim('每個專案將在此資料夾下建立以專案名稱命名的子資料夾。'));
    return;
  }

  const root = getMemoryRootPath();
  if (!root) {
    logger.info('尚未設定記憶主資料夾 (No memory root configured).');
    console.log(pc.yellow('請執行：'));
    console.log(pc.cyan(`  skillmcpsync memory root set "${getSuggestedMemoryRoot()}"`));
    return;
  }

  const manager = new MemoryRootManager(root);
  const projects = manager.listProjects();
  logger.header(`記憶主資料夾 (Memory Root): ${pc.cyan(root)}`);
  console.log(pc.dim(`已建立 ${projects.length} 個專案記憶資料夾。`));
  logger.divider();
}

/**
 * `memory projects` — list every per-project memory folder under the root.
 */
export function memoryProjectsCommand(): void {
  const root = requireMemoryRoot();
  if (!root) return;

  const manager = new MemoryRootManager(root);
  const projects = manager.listProjects();

  logger.header(`專案記憶資料夾 (Project Memory Folders) — ${pc.cyan(root)}`);
  if (projects.length === 0) {
    logger.info('尚無任何專案記憶資料夾。執行 `skillmcpsync memory project init` 建立。');
    return;
  }

  for (const project of projects) {
    console.log(
      `${pc.bold(pc.green(project.name))}  ${pc.dim(project.projectPath || '(unknown project path)')}`
    );
    console.log(pc.dim(`  ${project.memoryFile}`));
  }
  logger.divider();
}

/**
 * `memory show` — unified view of EVERYTHING for the current project:
 * cognitive AGENT_MEMORY.md + shared pool + blackboard + ACL, all in one folder.
 */
export function memoryShowCommand(options: { vault?: string; project?: string } = {}): void {
  const { vault, acl, pool, blackboard, memoryDir, projectMemoryDir } = getMemoryContext(
    options.vault,
    options.project
  );

  logger.header(`統一專案記憶 (Unified Project Memory)`);
  console.log(`${pc.bold('資料夾 (Folder):')} ${pc.cyan(memoryDir)}`);
  if (projectMemoryDir) {
    console.log(pc.dim('此資料夾包含 AGENT_MEMORY.md、shared-memory.json、blackboard.json、acl.json、meta.json'));
  } else {
    console.log(pc.yellow('尚未設定記憶主資料夾，目前使用全域 vault 記憶。執行 `skillmcpsync memory root set <path>` 啟用統一資料夾。'));
  }
  logger.divider();

  // 1. Cognitive project memory
  const memoryFile = path.join(memoryDir, 'AGENT_MEMORY.md');
  console.log(pc.bold(pc.magenta('## 🧠 AGENT_MEMORY.md (認知記憶)')));
  if (fs.existsSync(memoryFile)) {
    console.log(fs.readFileSync(memoryFile, 'utf8'));
  } else {
    console.log(pc.dim('(尚未建立，執行 `skillmcpsync memory project init` 建立)'));
  }
  logger.divider();

  // 2. Shared memory pool
  const entries = Object.values(pool.getAllEntries());
  const namespaces = Array.from(new Set(entries.map((e) => e.namespace))).sort();
  console.log(pc.bold(pc.magenta(`## 🤝 Shared Memory (${entries.length} entries)`)));
  if (entries.length === 0) {
    console.log(pc.dim('(尚無共享記憶條目)'));
  } else {
    for (const ns of namespaces) {
      console.log(pc.bold(pc.cyan(`[${ns}]`)));
      for (const entry of entries.filter((e) => e.namespace === ns)) {
        console.log(`  ${pc.green(entry.key)} ${pc.dim(`v${entry.version} @${entry.author}`)}`);
        console.log(`    ${entry.value}`);
      }
    }
  }
  logger.divider();

  // 3. Blackboard
  console.log(pc.bold(pc.magenta('## 📋 Blackboard')));
  const state = blackboard.getState();
  if (state.assembledSolution) {
    console.log(state.assembledSolution);
  } else {
    console.log(pc.dim('(尚無彙整方案)'));
  }
  logger.divider();

  // 4. ACL summary
  console.log(pc.bold(pc.magenta('## 🔐 Access Control')));
  console.log(acl.describe());
  logger.divider();
}

export function memoryProjectInitCommand(
  targetDir?: string,
  options: { name?: string; rules?: boolean } = {}
): void {
  const root = requireMemoryRoot();
  if (!root) return;

  const dir = targetDir || process.cwd();
  const config = loadConfig();
  const globalMemoryDir = path.join(config.vaultPath, 'memory');

  // Create the full unified store: AGENT_MEMORY.md + shared-memory.json +
  // blackboard.json + acl.json + meta.json, all in one project folder.
  const store = ensureProjectMemoryStore(dir, globalMemoryDir, options.name);

  const mgr = new ProjectMemoryManager(dir, 'AGENT_MEMORY.md', { memoryRoot: root });
  if (options.rules !== false) {
    mgr.injectAgentRules();
  }

  logger.success(`Initialized Unified Project Memory in: ${pc.bold(pc.cyan(store.dir))}`);
  console.log(pc.dim(`Centralized under memory root: ${pc.cyan(root)}`));
  console.log(pc.dim('Folder contains: AGENT_MEMORY.md, shared-memory.json, blackboard.json, acl.json, meta.json'));
  if (store.migrated) {
    console.log(pc.green('✔ Imported existing global shared memory into this project folder.'));
  }
  console.log(pc.dim('Injected mandatory reading rules into .cursorrules, CLAUDE.md, .windsurfrules, and .opencode/rules/'));
  console.log(pc.green('All agents will now read AGENT_MEMORY.md before starting work!'));
}

export function memoryProjectLogCommand(
  summary: string,
  targetDir?: string,
  options: { agent?: string; files?: string; decisions?: string } = {}
): void {
  const root = requireMemoryRoot();
  if (!root) return;

  const dir = targetDir || process.cwd();
  const mgr = new ProjectMemoryManager(dir, 'AGENT_MEMORY.md', { memoryRoot: root });
  const agent = options.agent || 'agent';
  const files = options.files ? options.files.split(',').map((s) => s.trim()) : undefined;

  mgr.recordAction({
    timestamp: new Date().toISOString(),
    agent,
    summary,
    filesTouched: files,
    keyDecisions: options.decisions,
  });

  logger.success(`Logged action by @${pc.magenta(agent)} into: ${pc.bold(pc.cyan(mgr.getMemoryFilePath()))}`);
}

export function memoryArchiveCommand(targetDir?: string): void {
  const root = requireMemoryRoot();
  if (!root) return;

  const dir = targetDir || process.cwd();
  const mgr = new ProjectMemoryManager(dir, 'AGENT_MEMORY.md', { memoryRoot: root });
  const result = mgr.archiveHistory();

  if (!result.archived) {
    logger.info(`沒有可封存的歷史記錄 (${result.reason || 'empty'})。`);
    return;
  }

  logger.success(
    `已將 ${result.entries} 筆歷史記錄移至新檔案：${pc.bold(pc.cyan(result.archivePath))}`
  );
  console.log(pc.dim(`主記憶檔歷史區段已清空：${mgr.getMemoryFilePath()}`));
}

export function memoryProjectReadCommand(targetDir?: string): void {
  const root = requireMemoryRoot();
  if (!root) return;

  const dir = targetDir || process.cwd();
  const mgr = new ProjectMemoryManager(dir, 'AGENT_MEMORY.md', { memoryRoot: root });
  const content = mgr.readMemory();

  logger.header(`Project Memory: ${pc.cyan(mgr.getMemoryFilePath())}`);
  console.log(content);
  logger.divider();
}

export function memoryDirectiveCommand(options: {
  inject?: boolean;
  project?: string;
  vault?: string;
}): void {
  const targetDir = options.project || process.cwd();
  const projectName = path.basename(path.resolve(targetDir));
  const directive = getProjectAgentDirective(projectName);

  logger.header(`${projectName} 專案 Agent 開工核心準則 (${projectName} Directive)`);
  console.log(pc.cyan(directive));
  logger.divider();

  const { vault, pool, blackboard } = getMemoryContext(options.vault, options.project);

  // Write to shared memory pool under research/project_directive
  try {
    pool.write('system', 'research', `${projectName.toLowerCase()}_directive`, directive);
    vault.writeSharedMemory(pool.exportData());
    vault.writeBlackboard(blackboard.getState());
    logger.success(`Saved ${projectName} directive into Shared Memory pool: [research/${projectName.toLowerCase()}_directive]`);
  } catch {
    // ignore
  }

  if (options.inject) {
    const mgr = new ProjectMemoryManager(targetDir);
    const res = mgr.injectProjectDirective(projectName);
    logger.success(`Injected ${projectName} Directive into ${res.injected.length} rule files in: ${pc.bold(pc.cyan(targetDir))}`);
    console.log(pc.dim(`Files updated: ${res.injected.join(', ')}`));
  }
}

export function memoryPromptFocusinCommand(options: {
  inject?: boolean;
  project?: string;
  vault?: string;
}): void {
  memoryDirectiveCommand(options);
}
