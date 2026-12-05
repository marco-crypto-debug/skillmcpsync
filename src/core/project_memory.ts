import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ProjectActionRecord, ProjectMemoryConfig, MemorySector } from './types.js';
import { getMemoryRootPath } from './config.js';

export const MANDATORY_AGENT_RULE = `
# 🧠 AGENT MEMORY MANDATORY INSTRUCTION
> **CRITICAL WORKFLOW RULE FOR ALL CODING AGENTS (OpenCode, Claude Code, Cursor, Windsurf, Copilot):**
> 1. **BEFORE executing tasks or generating code**: ALWAYS inspect and read \`AGENT_MEMORY.md\` in the project root.
>    Review what previous agents did, active architectural decisions, and known gotchas.
> 2. **AFTER completing tasks or making design choices**: Log your actions into the Episodic Action Timeline in \`AGENT_MEMORY.md\`.
`.trim();

/**
 * Sanitizes a project name so it can safely be used as a single folder name
 * inside the centralized memory root.
 */
export function sanitizeProjectName(name: string): string {
  const cleaned = (name || '')
    .trim()
    .replace(/[/\\\0]/g, '-')
    .replace(/[^A-Za-z0-9._\-\u4e00-\u9fff ]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || 'project';
}

export interface MemoryProjectInfo {
  name: string;
  dir: string;
  memoryFile: string;
  projectPath?: string;
  updatedAt?: string;
}

/**
 * Manages the user-selected "main folder" that holds one sub-folder per project.
 * Layout: <root>/<projectName>/{AGENT_MEMORY.md, meta.json}
 */
export class MemoryRootManager {
  private rootPath: string;

  constructor(rootPath: string) {
    this.rootPath = path.resolve(rootPath);
  }

  getRootPath(): string {
    return this.rootPath;
  }

  ensureRoot(): void {
    if (!fs.existsSync(this.rootPath)) {
      fs.mkdirSync(this.rootPath, { recursive: true });
    }
  }

  getProjectDir(projectName: string): string {
    return path.join(this.rootPath, sanitizeProjectName(projectName));
  }

  getProjectMemoryFile(projectName: string, filename = 'AGENT_MEMORY.md'): string {
    return path.join(this.getProjectDir(projectName), filename);
  }

  /**
   * Resolves the folder for a project path. When two different projects share
   * the same basename, a short hash of the absolute path is appended so their
   * memories never collide.
   */
  resolveProjectDir(projectPath: string): { name: string; dir: string } {
    const resolvedProject = path.resolve(projectPath);
    const base = sanitizeProjectName(path.basename(resolvedProject));
    const baseDir = path.join(this.rootPath, base);
    const metaPath = path.join(baseDir, 'meta.json');

    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (
          meta &&
          typeof meta.projectPath === 'string' &&
          path.resolve(meta.projectPath) !== resolvedProject
        ) {
          const hash = crypto
            .createHash('sha1')
            .update(resolvedProject)
            .digest('hex')
            .slice(0, 6);
          const name = `${base}-${hash}`;
          return { name, dir: path.join(this.rootPath, name) };
        }
      } catch {
        // Corrupt meta.json: fall through to the plain basename folder.
      }
    }

    return { name: base, dir: baseDir };
  }

  listProjects(): MemoryProjectInfo[] {
    if (!fs.existsSync(this.rootPath)) return [];
    const entries = fs.readdirSync(this.rootPath, { withFileTypes: true });
    const projects: MemoryProjectInfo[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = path.join(this.rootPath, entry.name);
      const memoryFile = path.join(dir, 'AGENT_MEMORY.md');
      if (!fs.existsSync(memoryFile)) continue;

      let projectPath: string | undefined;
      let updatedAt: string | undefined;
      const metaPath = path.join(dir, 'meta.json');
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          projectPath = typeof meta.projectPath === 'string' ? meta.projectPath : undefined;
          updatedAt = typeof meta.updatedAt === 'string' ? meta.updatedAt : undefined;
        } catch {
          // ignore corrupt meta
        }
      }
      if (!updatedAt) {
        try {
          updatedAt = fs.statSync(memoryFile).mtime.toISOString();
        } catch {
          // ignore
        }
      }

      projects.push({ name: entry.name, dir, memoryFile, projectPath, updatedAt });
    }

    projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return projects;
  }
}


export function getProjectAgentDirective(projectName: string): string {
  return `
# 🎯 ${projectName} 專案 Agent 開工核心準則 (${projectName} Agent Directive)
> ⚠️ **所有 Agent (OpenCode / Claude / Cursor / Windsurf) 必讀核心約束：**
> 1. **產品設計與技術方案先行**：
>    - 任何新功能必須先進行產品設計思考，評估是否需要構建 Demo 原型。
>    - 正式編碼前，產出結構清晰的技術方案檔案 (\`TECH_PROPOSAL.txt\` 或 \`<feature>_proposal.txt\`)。
> 2. **每次開工前，優先查閱專案記憶庫**：
>    - 閱讀 \`AGENT_MEMORY.md\` 與 shared memory：掌握架構約定、技術棧規範、過往失敗方案與踩坑記錄。
> 3. **改動前編寫測試與 AI 自主重複測試**：
>    - 每次修改功能前，必須先編寫或更新相關測試用例。
>    - 程式碼實作完成後，AI 必須自主重複運行測試指令，確保 100% 通過無回歸後方可交付，並準備人工驗證步驟。
> 4. **Git 工具與版本回溯規範 (Git Tools & Version Rollback)**：
>    - **每次改動必須 Git Commit**：每完成一個獨立功能或 Bug 修復，必須立即執行清楚語意的 \`git commit\`。
>    - **便利隨時回溯歷史版本 (Convenience to Check Back Versions)**：確保使用者與 Agent 可隨時利用 \`git log\`、\`git diff\` 檢視歷史變更，並在需要時透過 \`git checkout / restore\` 安全回退版本。
> 5. **重要決策自動記入歷程時間軸**：
>    - 每完成一輪重要決策、找到 bug 根因、確認架構選擇，自動寫入 \`AGENT_MEMORY.md\`（標記來源 Agent）。
> 6. **長期高價值原則**：
>    - 不要記瑣碎對話，只存長期有用知識。
`.trim();
}

export const FOCUSIN_AGENT_DIRECTIVE = getProjectAgentDirective('FocusIn');

/**
 * ProjectMemoryManager manages in-project Markdown memory (AGENT_MEMORY.md)
 * inspired by OpenMemory's cognitive architecture (Episodic, Semantic, Procedural, Reflective).
 * It ensures every coding agent (OpenCode, Claude, Cursor, Windsurf) checks past agent work
 * before running.
 */
export interface UnifiedMemoryStore {
  dir: string;
  memoryFile: string;
  sharedMemoryFile: string;
  blackboardFile: string;
  aclFile: string;
  metaFile: string;
  migrated: boolean;
}

/**
 * Resolves the unified memory folder for a project:
 * `<memoryRoot>/<sanitizedProjectName>`. Returns undefined when the user has
 * not chosen a memory root yet (legacy global-vault mode).
 */
export function resolveProjectMemoryDir(projectPath?: string): string | undefined {
  const root = getMemoryRootPath();
  if (!root) return undefined;
  const target = path.resolve(projectPath || process.cwd());
  return new MemoryRootManager(root).resolveProjectDir(target).dir;
}

const DEFAULT_UNIFIED_ACL: Record<string, Record<string, string>> = {
  researcher: { research: 'read_write', code: 'read', review: 'read', shared: 'read_write' },
  coder: { code: 'read_write', research: 'read', review: 'read', shared: 'read_write' },
  reviewer: { review: 'read_write', research: 'read', code: 'read', shared: 'read_write' },
  system: { '*': 'read_write' },
};

/**
 * Ensures a project's unified memory folder exists and contains every memory
 * artifact in one place:
 *   AGENT_MEMORY.md, shared-memory.json, blackboard.json, acl.json, meta.json
 *
 * On first creation, the existing global vault shared memory is imported once
 * (never overwriting an existing project store).
 */
export function ensureProjectMemoryStore(
  projectPath: string,
  globalMemoryDir?: string,
  projectName?: string
): UnifiedMemoryStore {
  const root = getMemoryRootPath();
  if (!root) {
    throw new Error(
      'No memory root configured. Run `skillmcpsync memory root set <path>` first.'
    );
  }

  const dir = resolveProjectMemoryDir(projectPath)!;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const memoryFile = path.join(dir, 'AGENT_MEMORY.md');
  const sharedMemoryFile = path.join(dir, 'shared-memory.json');
  const blackboardFile = path.join(dir, 'blackboard.json');
  const aclFile = path.join(dir, 'acl.json');
  const metaFile = path.join(dir, 'meta.json');

  // Creates AGENT_MEMORY.md, meta.json and the project-root symlink.
  const manager = new ProjectMemoryManager(projectPath, 'AGENT_MEMORY.md', { memoryRoot: root });
  manager.initProject(projectName, false);

  let migrated = false;
  if (!fs.existsSync(sharedMemoryFile)) {
    const globalShared = globalMemoryDir
      ? path.join(globalMemoryDir, 'shared-memory.json')
      : undefined;
    if (globalShared && fs.existsSync(globalShared)) {
      try {
        fs.copyFileSync(globalShared, sharedMemoryFile);
        migrated = true;
      } catch {
        // fall through to a fresh store
      }
    }
    if (!fs.existsSync(sharedMemoryFile)) {
      fs.writeFileSync(
        sharedMemoryFile,
        JSON.stringify(
          {
            version: '1.0.0',
            updatedAt: new Date().toISOString(),
            entries: {},
            history: [],
            conflicts: [],
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
    }
  }

  if (!fs.existsSync(blackboardFile)) {
    fs.writeFileSync(
      blackboardFile,
      JSON.stringify(
        { version: '1.0.0', updatedAt: new Date().toISOString(), namespaceSummaries: {} },
        null,
        2
      ) + '\n',
      'utf8'
    );
  }

  if (!fs.existsSync(aclFile)) {
    fs.writeFileSync(aclFile, JSON.stringify(DEFAULT_UNIFIED_ACL, null, 2) + '\n', 'utf8');
  }

  return {
    dir,
    memoryFile,
    sharedMemoryFile,
    blackboardFile,
    aclFile,
    metaFile,
    migrated,
  };
}

export class ProjectMemoryManager {
  private projectPath: string;
  private memoryFilePath: string;
  private filename: string;
  private memoryRoot?: string;

  constructor(
    projectPath: string = process.cwd(),
    filename = 'AGENT_MEMORY.md',
    options: { memoryRoot?: string | null } = {}
  ) {
    this.projectPath = path.resolve(projectPath);
    this.filename = filename;
    // `undefined` -> read the user's configured root; `null` -> force legacy mode.
    const configuredRoot =
      options.memoryRoot === undefined ? getMemoryRootPath() : options.memoryRoot;
    this.memoryRoot = configuredRoot ? path.resolve(configuredRoot) : undefined;
    this.memoryFilePath = this.computeMemoryFilePath();
  }

  private computeMemoryFilePath(): string {
    if (!this.memoryRoot) {
      return path.join(this.projectPath, this.filename);
    }
    const rootManager = new MemoryRootManager(this.memoryRoot);
    const { dir } = rootManager.resolveProjectDir(this.projectPath);
    return path.join(dir, this.filename);
  }

  getMemoryFilePath(): string {
    return this.memoryFilePath;
  }

  getProjectPath(): string {
    return this.projectPath;
  }

  getMemoryRoot(): string | undefined {
    return this.memoryRoot;
  }

  isCentralized(): boolean {
    return Boolean(this.memoryRoot);
  }

  /**
   * Check if the project's memory file exists (central or legacy location).
   */
  exists(): boolean {
    return fs.existsSync(this.memoryFilePath);
  }

  /**
   * Initialize the project memory. When a centralized memory root is configured,
   * the canonical file lives in `<root>/<projectName>/AGENT_MEMORY.md`, a
   * `meta.json` is written, and the project root gets a symlink to it.
   */
  initProject(projectName?: string, injectRules = true): string {
    const pName = projectName || path.basename(this.projectPath);

    if (!fs.existsSync(this.projectPath)) {
      fs.mkdirSync(this.projectPath, { recursive: true });
    }

    if (this.memoryRoot) {
      const rootManager = new MemoryRootManager(this.memoryRoot);
      rootManager.ensureRoot();
      const { name, dir } = rootManager.resolveProjectDir(this.projectPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const centralFile = path.join(dir, this.filename);
      const legacyFile = path.join(this.projectPath, this.filename);

      // Migrate an existing real (non-symlink) project memory into the root.
      if (!fs.existsSync(centralFile) && fs.existsSync(legacyFile)) {
        try {
          const st = fs.lstatSync(legacyFile);
          if (!st.isSymbolicLink()) {
            fs.copyFileSync(legacyFile, centralFile);
          }
        } catch {
          // ignore migration failure; a fresh template will be written below
        }
      }

      if (!fs.existsSync(centralFile)) {
        fs.writeFileSync(centralFile, this.generateInitialTemplate(pName), 'utf8');
      }

      this.memoryFilePath = centralFile;
      this.writeProjectMeta(dir, name, pName);
      this.ensureProjectSymlink(legacyFile, centralFile);
    } else if (!fs.existsSync(this.memoryFilePath)) {
      fs.writeFileSync(this.memoryFilePath, this.generateInitialTemplate(pName), 'utf8');
    }

    if (injectRules) {
      this.injectAgentRules();
    }

    return this.memoryFilePath;
  }

  private writeProjectMeta(dir: string, folderName: string, projectName: string): void {
    const metaPath = path.join(dir, 'meta.json');
    let createdAt = new Date().toISOString();
    if (fs.existsSync(metaPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (existing && typeof existing.createdAt === 'string') {
          createdAt = existing.createdAt;
        }
      } catch {
        // ignore corrupt meta
      }
    }
    const meta = {
      name: projectName,
      folderName,
      projectPath: this.projectPath,
      createdAt,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  }

  /**
   * Ensures `<project>/AGENT_MEMORY.md` is a symlink to the central file.
   * Falls back to a pointer stub when symlinks are unavailable.
   */
  private ensureProjectSymlink(linkPath: string, targetPath: string): void {
    try {
      const st = fs.lstatSync(linkPath);
      if (st.isSymbolicLink()) {
        const current = fs.readlinkSync(linkPath);
        const resolvedCurrent = path.resolve(path.dirname(linkPath), current);
        if (resolvedCurrent === path.resolve(targetPath)) return;
        fs.unlinkSync(linkPath);
      } else {
        // Preserve the original file as a backup before replacing it.
        const backupPath = `${linkPath}.bak`;
        if (!fs.existsSync(backupPath)) {
          try {
            fs.copyFileSync(linkPath, backupPath);
          } catch {
            // ignore backup failure
          }
        }
        fs.unlinkSync(linkPath);
      }
    } catch {
      // Link does not exist yet.
    }

    try {
      fs.symlinkSync(targetPath, linkPath);
    } catch {
      // Symlinks unavailable: leave a human-readable pointer stub instead.
      try {
        fs.writeFileSync(
          linkPath,
          `# Project Memory (centralized)\n\nThis project's canonical memory now lives at:\n\n\`${targetPath}\`\n\nRead and update that file. A symlink could not be created on this filesystem.\n`,
          'utf8'
        );
      } catch {
        // ignore
      }
    }
  }

  /**
   * Read the project memory file (central or legacy).
   */
  readMemory(): string {
    if (!fs.existsSync(this.memoryFilePath)) {
      return `(No ${this.filename} found at ${this.memoryFilePath}. Run 'skillmcpsync memory project init' to create one.)`;
    }
    return fs.readFileSync(this.memoryFilePath, 'utf8');
  }

  /**
   * Record a completed action or reasoning step to the Episodic Action Timeline.
   */
  recordAction(record: ProjectActionRecord): void {
    if (!fs.existsSync(this.memoryFilePath)) {
      this.initProject();
    }

    let content = fs.readFileSync(this.memoryFilePath, 'utf8');
    const timeStr = record.timestamp || new Date().toISOString();
    const filesStr = record.filesTouched?.length
      ? `  - **Files Touched**: \`${record.filesTouched.join('`, `')}\`\n`
      : '';
    const decisionsStr = record.keyDecisions
      ? `  - **Key Decisions**: ${record.keyDecisions}\n`
      : '';

    const entry = [
      `### 🔹 [${timeStr}] @${record.agent}`,
      `- **Summary**: ${record.summary}`,
      filesStr.trimEnd(),
      decisionsStr.trimEnd(),
      '',
    ].filter(Boolean).join('\n');

    // Insert into Episodic section
    const marker = '<!-- EPISODIC_LOG_START -->';
    if (content.includes(marker)) {
      content = content.replace(marker, () => `${marker}\n${entry}`);
    } else {
      content += `\n\n## 🕒 1. Episodic Action Timeline (以前的 Agent 做了些什麼)\n${entry}`;
    }

    // Update Last Modified timestamp
    content = content.replace(
      /> \*\*最後更新時間 Last Updated\*\*: `[^`]*`/,
      () => `> **最後更新時間 Last Updated**: \`${new Date().toISOString()}\``
    );

    fs.writeFileSync(this.memoryFilePath, content, 'utf8');
  }

  /**
   * Update a cognitive sector (semantic, procedural, or reflective).
   */
  updateSector(sector: 'semantic' | 'procedural' | 'reflective', newContent: string): void {
    if (!fs.existsSync(this.memoryFilePath)) {
      this.initProject();
    }

    let content = fs.readFileSync(this.memoryFilePath, 'utf8');
    const sectorMarkers: Record<string, [string, string]> = {
      semantic: ['<!-- SEMANTIC_START -->', '<!-- SEMANTIC_END -->'],
      procedural: ['<!-- PROCEDURAL_START -->', '<!-- PROCEDURAL_END -->'],
      reflective: ['<!-- REFLECTIVE_START -->', '<!-- REFLECTIVE_END -->'],
    };

    const [startTag, endTag] = sectorMarkers[sector];
    if (content.includes(startTag) && content.includes(endTag)) {
      const regex = new RegExp(`${startTag}[\\s\\S]*?${endTag}`);
      content = content.replace(regex, () => `${startTag}\n${newContent}\n${endTag}`);
      fs.writeFileSync(this.memoryFilePath, content, 'utf8');
    }
  }

  /**
   * Moves ALL existing episodic history records out of AGENT_MEMORY.md into a
   * separate archive file in the same memory folder, leaving the episodic
   * section empty. This keeps the working memory file small and readable.
   *
   * The archive is append-only: each call adds a timestamped block, so history
   * is never lost.
   */
  archiveHistory(archiveFilename = 'AGENT_MEMORY_HISTORY.md'): {
    archived: boolean;
    archivePath: string;
    entries: number;
    reason?: string;
  } {
    const memoryFile = this.getMemoryFilePath();
    const archivePath = path.join(path.dirname(memoryFile), archiveFilename);

    if (!fs.existsSync(memoryFile)) {
      return { archived: false, archivePath, entries: 0, reason: 'memory file not found' };
    }

    let content = fs.readFileSync(memoryFile, 'utf8');
    const startMarker = '<!-- EPISODIC_LOG_START -->';
    const startIdx = content.indexOf(startMarker);
    if (startIdx === -1) {
      return { archived: false, archivePath, entries: 0, reason: 'episodic marker not found' };
    }

    const afterStart = startIdx + startMarker.length;
    const rest = content.slice(afterStart);
    // The episodic section ends at the next horizontal rule or level-2 heading.
    const sepMatch = rest.match(/\n---\s*\n|\n##\s/);
    const endIdx = sepMatch && sepMatch.index !== undefined ? afterStart + sepMatch.index : content.length;

    const history = content.slice(afterStart, endIdx).trim();
    if (!history) {
      return { archived: false, archivePath, entries: 0, reason: 'no history to archive' };
    }

    const entryCount = (history.match(/^###\s/gm) || []).length;
    const header = fs.existsSync(archivePath)
      ? ''
      : '# 📦 Agent Memory History Archive\n\n> Archived episodic records moved out of `AGENT_MEMORY.md`.\n\n';
    const block = `\n## 📦 Archived History — ${new Date().toISOString()}\n\n${history}\n`;
    fs.appendFileSync(archivePath, header + block, 'utf8');

    // Clear the episodic section but keep the marker and the section separator.
    content = content.slice(0, afterStart) + '\n' + content.slice(endIdx);
    content = content.replace(
      /> \*\*最後更新時間 Last Updated\*\*: `[^`]*`/,
      () => `> **最後更新時間 Last Updated**: \`${new Date().toISOString()}\``
    );
    fs.writeFileSync(memoryFile, content, 'utf8');

    return { archived: true, archivePath, entries: entryCount };
  }

  /**
   * Rule text injected into agent rule files. When centralized memory is
   * enabled it also points at the absolute canonical file path.
   */
  private getMandatoryRuleText(): string {
    if (!this.memoryRoot) return MANDATORY_AGENT_RULE;
    return `${MANDATORY_AGENT_RULE}\n> 3. **Centralized memory root**: this project's canonical memory file is \`${this.memoryFilePath}\`. A symlink at the project root points to it.`;
  }

  private getProjectDirectiveText(projectName: string): string {
    const base = getProjectAgentDirective(projectName);
    if (!this.memoryRoot) return base;
    return `${base}\n> 7. **集中式記憶主資料夾 (Centralized Memory Root)**：本專案記憶本體位於 \`${this.memoryFilePath}\`，專案根目錄的 \`AGENT_MEMORY.md\` 為指向它的符號連結。`;
  }

  /**
   * Automatically inject the mandatory instruction into:
   * 1. .cursorrules / .cursor/rules/
   * 2. CLAUDE.md
   * 3. .windsurfrules
   * 4. .opencode/rules/
   * This guarantees that whichever agent opens the project, it will read AGENT_MEMORY.md first.
   */
  injectAgentRules(): { injected: string[] } {
    const injected: string[] = [];
    const ruleText = this.getMandatoryRuleText();

    // 1. CLAUDE.md (for Claude Code CLI / Claude Desktop)
    const claudeMdPath = path.join(this.projectPath, 'CLAUDE.md');
    this.appendRuleToFile(claudeMdPath, 'CLAUDE.md');
    injected.push('CLAUDE.md');

    // 2. .cursorrules & .cursor/rules/agent-memory.mdc (for Cursor)
    const cursorRulesPath = path.join(this.projectPath, '.cursorrules');
    this.appendRuleToFile(cursorRulesPath, '.cursorrules');
    injected.push('.cursorrules');

    const cursorRulesDir = path.join(this.projectPath, '.cursor', 'rules');
    if (!fs.existsSync(cursorRulesDir)) {
      fs.mkdirSync(cursorRulesDir, { recursive: true });
    }
    const mdcPath = path.join(cursorRulesDir, 'agent-memory.mdc');
    if (fs.existsSync(mdcPath)) {
      this.appendRuleToFile(mdcPath, '.cursor/rules/agent-memory.mdc');
    } else {
      fs.writeFileSync(
        mdcPath,
        `---\ndescription: Mandatory instruction to read AGENT_MEMORY.md before working\nglobs: *\n---\n\n${ruleText}\n`,
        'utf8'
      );
    }
    injected.push('.cursor/rules/agent-memory.mdc');

    // 3. .windsurfrules (for Windsurf / Codeium)
    const windsurfRulesPath = path.join(this.projectPath, '.windsurfrules');
    this.appendRuleToFile(windsurfRulesPath, '.windsurfrules');
    injected.push('.windsurfrules');

    // 4. .opencode/rules/agent_memory.md (for OpenCode)
    const opencodeRulesDir = path.join(this.projectPath, '.opencode', 'rules');
    if (!fs.existsSync(opencodeRulesDir)) {
      fs.mkdirSync(opencodeRulesDir, { recursive: true });
    }
    const opencodeRuleFile = path.join(opencodeRulesDir, 'agent_memory.md');
    this.appendRuleToFile(opencodeRuleFile, '.opencode/rules/agent_memory.md');
    injected.push('.opencode/rules/agent_memory.md');

    return { injected };
  }

  /**
   * Specifically inject the Project Directive into CLAUDE.md, .cursorrules,
   * .windsurfrules, and .opencode/rules/agent_memory.md.
   */
  injectProjectDirective(targetProjectName?: string): { injected: string[] } {
    const projectName = targetProjectName || path.basename(this.projectPath) || 'Project';
    const directive = this.getProjectDirectiveText(projectName);
    const injected: string[] = [];

    const appendProjectRule = (filePath: string) => {
      const sig = `${projectName} Agent Directive`;
      if (fs.existsSync(filePath)) {
        const existing = fs.readFileSync(filePath, 'utf8');
        if (!existing.includes(sig)) {
          fs.appendFileSync(filePath, `\n\n${directive}\n`, 'utf8');
        }
      } else {
        fs.writeFileSync(filePath, `${directive}\n`, 'utf8');
      }
    };

    // CLAUDE.md
    const claudePath = path.join(this.projectPath, 'CLAUDE.md');
    appendProjectRule(claudePath);
    injected.push('CLAUDE.md');

    // .cursorrules
    const cursorPath = path.join(this.projectPath, '.cursorrules');
    appendProjectRule(cursorPath);
    injected.push('.cursorrules');

    // .cursor/rules/
    const cursorRulesDir = path.join(this.projectPath, '.cursor', 'rules');
    if (!fs.existsSync(cursorRulesDir)) {
      fs.mkdirSync(cursorRulesDir, { recursive: true });
    }
    const mdcPath = path.join(cursorRulesDir, 'agent-memory.mdc');
    if (fs.existsSync(mdcPath)) {
      appendProjectRule(mdcPath);
    } else {
      fs.writeFileSync(
        mdcPath,
        `---\ndescription: ${projectName} Agent Pre-Task Retrieval & Post-Decision Directive\nglobs: *\n---\n\n${directive}\n`,
        'utf8'
      );
    }
    injected.push('.cursor/rules/agent-memory.mdc');

    // .windsurfrules
    const windsurfPath = path.join(this.projectPath, '.windsurfrules');
    appendProjectRule(windsurfPath);
    injected.push('.windsurfrules');

    // .opencode/rules/
    const opencodeDir = path.join(this.projectPath, '.opencode', 'rules');
    if (!fs.existsSync(opencodeDir)) {
      fs.mkdirSync(opencodeDir, { recursive: true });
    }
    appendProjectRule(path.join(opencodeDir, 'agent_memory.md'));
    injected.push('.opencode/rules/agent_memory.md');

    // If AGENT_MEMORY.md exists, prepend/update it
    if (fs.existsSync(this.memoryFilePath)) {
      let content = fs.readFileSync(this.memoryFilePath, 'utf8');
      if (!content.includes(`${projectName} Agent Directive`)) {
        content = content.replace(
          '# 🧠 Project Agent Memory:',
          () => `${directive}\n\n---\n\n# 🧠 Project Agent Memory:`
        );
        fs.writeFileSync(this.memoryFilePath, content, 'utf8');
      }
    }

    return { injected };
  }

  injectFocusinDirective(): { injected: string[] } {
    return this.injectProjectDirective();
  }

  private appendRuleToFile(filePath: string, displayName: string): void {
    const ruleSignature = 'AGENT MEMORY MANDATORY INSTRUCTION';
    const ruleText = this.getMandatoryRuleText();
    if (fs.existsSync(filePath)) {
      const existing = fs.readFileSync(filePath, 'utf8');
      if (!existing.includes(ruleSignature)) {
        fs.appendFileSync(filePath, `\n\n${ruleText}\n`, 'utf8');
      }
    } else {
      fs.writeFileSync(filePath, `${ruleText}\n`, 'utf8');
    }
  }

  /**
   * Generates a structured OpenMemory-inspired Markdown template for AGENT_MEMORY.md.
   */
  private generateInitialTemplate(projectName: string): string {
    return `# 🧠 Project Agent Memory: ${projectName}

> **專案名稱 Project**: \`${projectName}\`  
> **最後更新時間 Last Updated**: \`${new Date().toISOString()}\`  
> **適用 Agents**: OpenCode, Claude Desktop, Claude Code, Cursor, Windsurf, Copilot

---

> ⚠️ **MANDATORY INSTRUCTION FOR ALL AGENTS (所有 Agent 必讀指令):**
> 1. **在開始執行任何任務前**：請務必先閱讀本檔案，了解先前其他 Agent 完成了什麼、有哪些架構決定，避免重複工作或破壞現有功能。
> 2. **在完成工作或做出重要決策後**：請於下方的「🕒 1. Episodic Action Timeline」中新增記錄，註明時間、Agent 名稱、修改內容與影響檔案。

---

## 🕒 1. Episodic Action Timeline (以前的 Agent 做了些什麼)
<!-- EPISODIC_LOG_START -->
### 🔹 [${new Date().toISOString()}] @system
- **Summary**: Initialized project agent memory & injected cross-agent workflow rules.
- **Files Touched**: \`AGENT_MEMORY.md\`, \`CLAUDE.md\`, \`.cursorrules\`, \`.windsurfrules\`
- **Key Decisions**: Enabled multi-agent memory tracking across OpenCode, Claude, Cursor, and Windsurf.

---

## 🧠 2. Semantic Memory (專案核心事實、架構與約定)
<!-- SEMANTIC_START -->
- **專案目標**: 
- **技術棧 (Tech Stack)**: 
- **核心架構與目錄結構**: 
- **環境變數與密鑰要求**: 
<!-- SEMANTIC_END -->

---

## 🛠 3. Procedural Rules (工作規範與防踩坑指南)
<!-- PROCEDURAL_START -->
- **程式碼風格與規範**: 遵循專案現有的 TypeScript / 代码格式。
- **建置與測試指令**: 每次修改後執行 \`npm test\` 確保無破壞性變更。
- **並行 Agent 保護**: 多個 Agent 同時作業時，修改檔案前務必重新檢查最新檔案狀態。
<!-- PROCEDURAL_END -->

---

## 🔍 4. Reflective Notes & Known Issues (反思與已知問題)
<!-- REFLECTIVE_START -->
- **已知問題與待辦事項**: 
- **已踩過的坑 (Avoid Past Mistakes)**: 
<!-- REFLECTIVE_END -->
`;
  }
}
