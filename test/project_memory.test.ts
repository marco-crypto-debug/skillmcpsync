import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ProjectMemoryManager } from '../src/core/project_memory.js';

test('ProjectMemoryManager: initializes AGENT_MEMORY.md and injects agent rules', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-'));
  const mgr = new ProjectMemoryManager(tmpDir, 'AGENT_MEMORY.md', { memoryRoot: null });

  const memFile = mgr.initProject('TestProject', true);
  assert.equal(fs.existsSync(memFile), true);

  const content = fs.readFileSync(memFile, 'utf8');
  assert.match(content, /Project Agent Memory: TestProject/);
  assert.match(content, /1\. Episodic Action Timeline/);
  assert.match(content, /2\. Semantic Memory/);
  assert.match(content, /3\. Procedural Rules/);
  assert.match(content, /4\. Reflective Notes/);

  // Check rule injections into all coding agents
  assert.equal(fs.existsSync(path.join(tmpDir, 'CLAUDE.md')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, '.cursorrules')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, '.cursor/rules/agent-memory.mdc')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, '.windsurfrules')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, '.opencode/rules/agent_memory.md')), true);

  // Check rule content
  const claudeMd = fs.readFileSync(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
  assert.match(claudeMd, /AGENT MEMORY MANDATORY INSTRUCTION/);
  assert.match(claudeMd, /read `AGENT_MEMORY\.md`/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: records actions to episodic timeline', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-log-'));
  const mgr = new ProjectMemoryManager(tmpDir, 'AGENT_MEMORY.md', { memoryRoot: null });
  mgr.initProject('LogProject');

  mgr.recordAction({
    timestamp: '2026-10-25T01:30:00Z',
    agent: 'claude-code',
    summary: 'Refactored authentication middleware',
    filesTouched: ['src/auth.ts', 'src/server.ts'],
    keyDecisions: 'Switched to JWT bearer tokens',
  });

  const content = mgr.readMemory();
  assert.match(content, /@claude-code/);
  assert.match(content, /Refactored authentication middleware/);
  assert.match(content, /src\/auth\.ts/);
  assert.match(content, /Switched to JWT bearer tokens/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: preserves $ replacement tokens and coexisting rules', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-safe-'));
  const mgr = new ProjectMemoryManager(tmpDir, 'AGENT_MEMORY.md', { memoryRoot: null });
  mgr.initProject('SafeProj', true);
  mgr.injectProjectDirective('SafeProj');
  mgr.injectAgentRules();

  // Both directive and mandatory instruction should coexist in .mdc and .opencode/rules
  const mdc = fs.readFileSync(path.join(tmpDir, '.cursor/rules/agent-memory.mdc'), 'utf8');
  assert.match(mdc, /SafeProj Agent Directive/);
  assert.match(mdc, /AGENT MEMORY MANDATORY INSTRUCTION/);

  const opencodeRule = fs.readFileSync(path.join(tmpDir, '.opencode/rules/agent_memory.md'), 'utf8');
  assert.match(opencodeRule, /SafeProj Agent Directive/);
  assert.match(opencodeRule, /AGENT MEMORY MANDATORY INSTRUCTION/);

  // Special regex replacement sequences ($&, $$, $`, $') must not be mangled
  mgr.recordAction({
    timestamp: '2026-11-13T10:00:00Z',
    agent: 'cursor',
    summary: "Fixed regex replace tokens $& and $$ and $' in templates",
  });
  mgr.updateSector('semantic', 'Cost formula uses $$100 and match token $& literally.');

  const mem = mgr.readMemory();
  assert.equal(mem.includes("Fixed regex replace tokens $& and $$ and $' in templates"), true);
  assert.equal(mem.includes('Cost formula uses $$100 and match token $& literally.'), true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Centralized memory root (user-selected main folder, one sub-folder/project)
// ---------------------------------------------------------------------------

import {
  MemoryRootManager,
  sanitizeProjectName,
} from '../src/core/project_memory.js';
import { getMemoryRootPath, setMemoryRootPath } from '../src/core/config.js';

test('MemoryRootManager: sanitizes project names safely', () => {
  assert.equal(sanitizeProjectName('My Project'), 'My-Project');
  assert.equal(sanitizeProjectName('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeProjectName('a/b\\c'), 'a-b-c');
  assert.equal(sanitizeProjectName(''), 'project');
  assert.equal(sanitizeProjectName('..'), 'project');
  assert.equal(sanitizeProjectName('專案名稱'), '專案名稱');
});

test('ProjectMemoryManager: centralized root creates per-project folder, meta.json and symlink', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-root-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectDir = path.join(tmpDir, 'my-app');
  fs.mkdirSync(projectDir, { recursive: true });

  const mgr = new ProjectMemoryManager(projectDir, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  const memFile = mgr.initProject('My App', false);

  // Canonical file lives under <root>/<projectName>/
  assert.equal(memFile, path.join(rootDir, 'my-app', 'AGENT_MEMORY.md'));
  assert.equal(fs.existsSync(memFile), true);
  assert.match(fs.readFileSync(memFile, 'utf8'), /Project Agent Memory: My App/);

  // meta.json records the project path
  const meta = JSON.parse(fs.readFileSync(path.join(rootDir, 'my-app', 'meta.json'), 'utf8'));
  assert.equal(meta.projectPath, projectDir);
  assert.equal(meta.name, 'My App');

  // Project root gets a symlink pointing at the central file
  const linkPath = path.join(projectDir, 'AGENT_MEMORY.md');
  assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true);
  assert.equal(fs.realpathSync(linkPath), fs.realpathSync(memFile));

  // listProjects sees it
  const projects = new MemoryRootManager(rootDir).listProjects();
  assert.equal(projects.length, 1);
  assert.equal(projects[0].name, 'my-app');
  assert.equal(projects[0].projectPath, projectDir);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: recordAction and updateSector write to the central file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-root-log-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectDir = path.join(tmpDir, 'app');
  fs.mkdirSync(projectDir, { recursive: true });

  const mgr = new ProjectMemoryManager(projectDir, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  mgr.initProject('App', false);
  mgr.recordAction({
    timestamp: '2026-12-05T00:00:00Z',
    agent: 'claude-code',
    summary: 'Centralized memory works',
  });
  mgr.updateSector('semantic', 'Centralized root is the source of truth.');

  const central = fs.readFileSync(path.join(rootDir, 'app', 'AGENT_MEMORY.md'), 'utf8');
  assert.match(central, /Centralized memory works/);
  assert.match(central, /Centralized root is the source of truth/);

  // The project-root symlink resolves to the same content
  const viaLink = fs.readFileSync(path.join(projectDir, 'AGENT_MEMORY.md'), 'utf8');
  assert.equal(viaLink, central);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: migrates an existing project memory into the root', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-migrate-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectDir = path.join(tmpDir, 'legacy');
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, 'AGENT_MEMORY.md'),
    '# Legacy memory\n\nImportant historical decision.\n',
    'utf8'
  );

  const mgr = new ProjectMemoryManager(projectDir, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  const memFile = mgr.initProject('Legacy', false);

  assert.match(fs.readFileSync(memFile, 'utf8'), /Important historical decision/);
  assert.equal(fs.lstatSync(path.join(projectDir, 'AGENT_MEMORY.md')).isSymbolicLink(), true);
  // Original content preserved as a backup
  assert.equal(fs.existsSync(path.join(projectDir, 'AGENT_MEMORY.md.bak')), true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: basename collisions get a hash suffix', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-collide-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectA = path.join(tmpDir, 'one', 'app');
  const projectB = path.join(tmpDir, 'two', 'app');
  fs.mkdirSync(projectA, { recursive: true });
  fs.mkdirSync(projectB, { recursive: true });

  const mgrA = new ProjectMemoryManager(projectA, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  const fileA = mgrA.initProject('App A', false);
  const mgrB = new ProjectMemoryManager(projectB, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  const fileB = mgrB.initProject('App B', false);

  assert.notEqual(fileA, fileB);
  assert.equal(path.basename(path.dirname(fileA)), 'app');
  assert.match(path.basename(path.dirname(fileB)), /^app-[0-9a-f]{6}$/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('config: memory root is unset by default and persists after selection', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-config-'));
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = tmpDir;
  try {
    assert.equal(getMemoryRootPath(), undefined);

    const chosen = path.join(tmpDir, 'my-memories');
    const resolved = setMemoryRootPath(chosen);
    assert.equal(resolved, path.resolve(chosen));
    assert.equal(fs.existsSync(chosen), true);
    assert.equal(getMemoryRootPath(), path.resolve(chosen));
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Unified per-project memory store (everything in one folder)
// ---------------------------------------------------------------------------

import {
  resolveProjectMemoryDir,
  ensureProjectMemoryStore,
} from '../src/core/project_memory.js';
import { VaultManager } from '../src/core/vault.js';

test('resolveProjectMemoryDir: undefined without root, project folder with root', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-resolve-'));
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = path.join(tmpDir, 'config');
  try {
    const projectDir = path.join(tmpDir, 'proj');
    fs.mkdirSync(projectDir, { recursive: true });
    assert.equal(resolveProjectMemoryDir(projectDir), undefined);

    const root = path.join(tmpDir, 'memories');
    setMemoryRootPath(root);
    assert.equal(resolveProjectMemoryDir(projectDir), path.join(root, 'proj'));
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ensureProjectMemoryStore: creates AGENT_MEMORY.md + shared/blackboard/acl/meta in one folder', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-store-'));
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = path.join(tmpDir, 'config');
  try {
    const root = path.join(tmpDir, 'memories');
    setMemoryRootPath(root);
    const projectDir = path.join(tmpDir, 'app');
    fs.mkdirSync(projectDir, { recursive: true });

    const store = ensureProjectMemoryStore(projectDir);
    assert.equal(store.dir, path.join(root, 'app'));
    for (const file of [
      store.memoryFile,
      store.sharedMemoryFile,
      store.blackboardFile,
      store.aclFile,
      store.metaFile,
    ]) {
      assert.equal(fs.existsSync(file), true, `missing ${file}`);
    }
    // All artifacts live in the SAME folder
    const dirs = new Set(
      [store.memoryFile, store.sharedMemoryFile, store.blackboardFile, store.aclFile, store.metaFile]
        .map((f) => path.dirname(f))
    );
    assert.equal(dirs.size, 1);
    assert.equal([...dirs][0], store.dir);
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ensureProjectMemoryStore: imports global shared memory once', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-migrate-'));
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = path.join(tmpDir, 'config');
  try {
    const root = path.join(tmpDir, 'memories');
    setMemoryRootPath(root);
    const projectDir = path.join(tmpDir, 'app');
    fs.mkdirSync(projectDir, { recursive: true });

    const globalMemoryDir = path.join(tmpDir, 'global-memory');
    fs.mkdirSync(globalMemoryDir, { recursive: true });
    fs.writeFileSync(
      path.join(globalMemoryDir, 'shared-memory.json'),
      JSON.stringify({
        version: '1.0.0',
        updatedAt: new Date().toISOString(),
        entries: {
          'code/legacy': {
            namespace: 'code',
            key: 'legacy',
            value: 'imported value',
            author: 'coder',
            version: 1,
            timestamp: Date.now(),
          },
        },
        history: [],
        conflicts: [],
      }),
      'utf8'
    );

    const store = ensureProjectMemoryStore(projectDir, globalMemoryDir);
    assert.equal(store.migrated, true);
    const imported = JSON.parse(fs.readFileSync(store.sharedMemoryFile, 'utf8'));
    assert.equal(imported.entries['code/legacy'].value, 'imported value');

    // Second call must not re-migrate / overwrite
    const store2 = ensureProjectMemoryStore(projectDir, globalMemoryDir);
    assert.equal(store2.migrated, false);
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('VaultManager: memoryDir redirects shared memory into the project folder', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-vault-'));
  const vaultPath = path.join(tmpDir, 'vault');
  const memoryDir = path.join(tmpDir, 'project-memory');
  const vault = new VaultManager(vaultPath, { memoryDir });
  vault.ensureStructure();

  const data = vault.readSharedMemory();
  data.entries['shared/test'] = {
    namespace: 'shared',
    key: 'test',
    value: 'hello',
    author: 'coder',
    version: 1,
    timestamp: Date.now(),
  };
  vault.writeSharedMemory(data);

  assert.equal(fs.existsSync(path.join(memoryDir, 'shared-memory.json')), true);
  assert.equal(fs.existsSync(path.join(vaultPath, 'memory', 'shared-memory.json')), false);
  assert.equal(vault.getMemoryDir(), memoryDir);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Archive history: move all episodic records into a new file
// ---------------------------------------------------------------------------

test('ProjectMemoryManager: archiveHistory moves all records to a new file and clears the section', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-archive-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectDir = path.join(tmpDir, 'app');
  fs.mkdirSync(projectDir, { recursive: true });

  const mgr = new ProjectMemoryManager(projectDir, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  mgr.initProject('App', false);
  mgr.recordAction({ timestamp: '2026-12-01T00:00:00Z', agent: 'claude', summary: 'First action' });
  mgr.recordAction({ timestamp: '2026-12-02T00:00:00Z', agent: 'cursor', summary: 'Second action' });

  const before = mgr.readMemory();
  assert.match(before, /First action/);
  assert.match(before, /Second action/);

  const result = mgr.archiveHistory();
  assert.equal(result.archived, true);
  // 1 initial @system entry from the template + 2 recorded actions
  assert.equal(result.entries, 3);
  assert.equal(fs.existsSync(result.archivePath), true);

  const archive = fs.readFileSync(result.archivePath, 'utf8');
  assert.match(archive, /First action/);
  assert.match(archive, /Second action/);
  assert.match(archive, /Archived History/);

  // Main memory file no longer contains the records but keeps the marker
  const after = mgr.readMemory();
  assert.equal(after.includes('First action'), false);
  assert.equal(after.includes('Second action'), false);
  assert.match(after, /<!-- EPISODIC_LOG_START -->/);
  // Other sectors are untouched
  assert.match(after, /2\. Semantic Memory/);

  // Second archive appends (append-only, never overwrites)
  mgr.recordAction({ timestamp: '2026-12-03T00:00:00Z', agent: 'windsurf', summary: 'Third action' });
  const result2 = mgr.archiveHistory();
  assert.equal(result2.archived, true);
  const archive2 = fs.readFileSync(result.archivePath, 'utf8');
  assert.match(archive2, /First action/);
  assert.match(archive2, /Third action/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ProjectMemoryManager: archiveHistory reports nothing to archive when empty', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-mem-archive-empty-'));
  const rootDir = path.join(tmpDir, 'memories');
  const projectDir = path.join(tmpDir, 'app');
  fs.mkdirSync(projectDir, { recursive: true });

  const mgr = new ProjectMemoryManager(projectDir, 'AGENT_MEMORY.md', { memoryRoot: rootDir });
  mgr.initProject('App', false);
  // Fresh template has one @system entry, so archive once first
  mgr.archiveHistory();
  const result = mgr.archiveHistory();
  assert.equal(result.archived, false);
  assert.equal(result.entries, 0);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('ensureProjectMemoryStore: honors custom projectName in AGENT_MEMORY.md and meta.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-custom-name-'));
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = path.join(tmpDir, 'config');
  try {
    const root = path.join(tmpDir, 'memories');
    setMemoryRootPath(root);
    const projectDir = path.join(tmpDir, 'my-repo');
    fs.mkdirSync(projectDir, { recursive: true });

    const store = ensureProjectMemoryStore(projectDir, undefined, 'Custom Display Name');
    const content = fs.readFileSync(store.memoryFile, 'utf8');
    const meta = JSON.parse(fs.readFileSync(store.metaFile, 'utf8'));
    assert.match(content, /Project Agent Memory: Custom Display Name/);
    assert.equal(meta.name, 'Custom Display Name');
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
