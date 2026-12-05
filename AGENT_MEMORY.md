# 🎯 skillmcpsync 專案 Agent 開工核心準則 (skillmcpsync Agent Directive)
> ⚠️ **所有 Agent (OpenCode / Claude / Cursor / Windsurf) 必讀核心約束：**
> 1. **產品設計與技術方案先行**：
>    - 任何新功能必須先進行產品設計思考，評估是否需要構建 Demo 原型。
>    - 正式編碼前，產出結構清晰的技術方案檔案 (`TECH_PROPOSAL.txt` 或 `<feature>_proposal.txt`)。
> 2. **每次開工前，優先查閱專案記憶庫**：
>    - 閱讀 `AGENT_MEMORY.md` 與 shared memory：掌握架構約定、技術棧規範、過往失敗方案與踩坑記錄。
> 3. **改動前編寫測試與 AI 自主重複測試**：
>    - 每次修改功能前，必須先編寫或更新相關測試用例。
>    - 程式碼實作完成後，AI 必須自主重複運行測試指令，確保 100% 通過無回歸後方可交付，並準備人工驗證步驟。
> 4. **Git 工具與版本回溯規範 (Git Tools & Version Rollback)**：
>    - **每次改動必須 Git Commit**：每完成一個獨立功能或 Bug 修復，必須立即執行清楚語意的 `git commit`。
>    - **便利隨時回溯歷史版本 (Convenience to Check Back Versions)**：確保使用者與 Agent 可隨時利用 `git log`、`git diff` 檢視歷史變更，並在需要時透過 `git checkout / restore` 安全回退版本。
> 5. **重要決策自動記入歷程時間軸**：
>    - 每完成一輪重要決策、找到 bug 根因、確認架構選擇，自動寫入 `AGENT_MEMORY.md`（標記來源 Agent）。
> 6. **長期高價值原則**：
>    - 不要記瑣碎對話，只存長期有用知識。

---

# 🧠 Project Agent Memory: skillmcpsync

> **專案名稱 Project**: `skillmcpsync`  
> **最後更新時間 Last Updated**: `2026-12-05T01:57:00.000Z`  
> **適用 Agents**: OpenCode, Claude Desktop, Claude Code, Cursor, Windsurf, Copilot

---

> ⚠️ **MANDATORY INSTRUCTION FOR ALL AGENTS (所有 Agent 必讀指令):**
> 1. **在開始執行任何任務前**：請務必先閱讀本檔案，了解先前其他 Agent 完成了什麼、有哪些架構決定，避免重複工作或破壞現有功能。
> 2. **在完成工作或做出重要決策後**：請於下方的「🕒 1. Episodic Action Timeline」中新增記錄，註明時間、Agent 名稱、修改內容與影響檔案。

---

## 🕒 1. Episodic Action Timeline (以前的 Agent 做了些什麼)
<!-- EPISODIC_LOG_START -->
### 🔹 [2026-12-06T01:28:00.000Z] @Gemini-4-Neon
- **Summary**: Fixed all 6 remaining bugs in the macOS app + unified memory integration, repacked `AgentHub.app` / `AgentHub.app.zip` / `AgentHub.dmg`, and installed `/Applications/AgentHub.app`.
  - **Files Touched**: `src/core/project_memory.ts`, `src/commands/memory.ts`, `src/sync/daemon.ts`, `test/project_memory.test.ts`, `macos/AgentHub/{DaemonClient,Views,SidebarView,Localization}.swift`
  - **Key Decisions**:
    - `DaemonClient.ensureUnifiedProjectStore(for:)`: creates `<memoryRoot>/<project>/` with SHA-1 collision suffix matching TS, migrates legacy `AGENT_MEMORY.md` + global `shared-memory.json` once, creates `blackboard.json`/`acl.json`/`meta.json`, and symlinks `<project>/AGENT_MEMORY.md -> central` (with `.bak` backup).
    - `selectMemoryRoot()`, `ProjectMemoryView.onAppear`, `archiveProjectHistory()`, `saveProjectMemoryRaw()`, `injectProjectDirective()`, and `logProjectAction()` all route through `ensureUnifiedProjectStore` so choosing a folder or clicking Archive History never fails on unmigrated projects.
    - Extracted `refreshSharedMemory()` and invoked it on `switchProject(to:)` and `selectMemoryRoot()` so Shared Memory and Project Memory stay unified per project.
    - Added Open Folder, Sync to Root, and Open Archive buttons with `.fixedSize()` + `.layoutPriority(1)` so Archive History is never squashed; localized remaining hardcoded strings.
    - Passed `options.name` through `ensureProjectMemoryStore` and added optional `project` routing to daemon `/api/memory` GET/POST.
  - **Verification**: `npx tsc --noEmit` clean; `npm test` 65/65 pass; `swiftc -O -target arm64-apple-macos13.0` exit 0 with zero warnings.
### 🔹 [2026-12-05T02:52:00.000Z] @DeepSeek-Harness
- **Summary**: Added an **Archive History** action (CLI + macOS app button) that moves ALL existing episodic history records out of `AGENT_MEMORY.md` into a new append-only `AGENT_MEMORY_HISTORY.md` in the same project memory folder, leaving the working memory file clean.
  - **Files Touched**: `src/core/project_memory.ts`, `src/commands/memory.ts`, `src/bin.ts`, `test/project_memory.test.ts`, `macos/AgentHub/{DaemonClient,Views,Localization}.swift`, `README.md`
  - **Key Decisions**:
    - `ProjectMemoryManager.archiveHistory()` extracts the content between `<!-- EPISODIC_LOG_START -->` and the next `---`/`## ` heading, appends it to `AGENT_MEMORY_HISTORY.md` under a timestamped `## 📦 Archived History — <ISO>` block, then clears the episodic section (marker preserved) and updates the Last Updated timestamp.
    - Archive is **append-only** — repeated archives never overwrite earlier history.
    - CLI: `skillmcpsync memory project archive [path]`.
    - macOS app: `DaemonClient.archiveProjectHistory()` + an "封存歷史 / Archive History" button in the Episodic Timeline toolbar; localized in zh-Hant / zh-Hans / en.
  - **Verification**: `npx tsc --noEmit` clean; `npm test` 64/64 pass (2 new archive tests: move+clear+append-only, empty case); `swiftc -target arm64-apple-macos13.0` clean; CLI end-to-end tested (3 records moved, main file cleared, archive contains them).
### 🔹 [2026-12-05T02:28:00.000Z] @DeepSeek-Harness
- **Summary**: Combined shared memory and project memory into **one unified folder per project** under the user-selected memory root, so all of a project's memory is in one place for easy control.
  - **Files Touched**: `unified_memory_proposal.txt` (new), `src/core/{vault,project_memory}.ts`, `src/commands/memory.ts`, `src/bin.ts`, `test/project_memory.test.ts`, `macos/AgentHub/{DaemonClient,Views}.swift`, `README.md`
  - **Key Decisions**:
    - **One folder per project**: `<memoryRoot>/<projectName>/` now contains `AGENT_MEMORY.md` (cognitive sectors) + `shared-memory.json` + `blackboard.json` + `acl.json` + `meta.json`.
    - `VaultManager` gained an optional `memoryDir` so shared-memory/blackboard/ACL reads+writes can be redirected into the project folder; defaults to `<vault>/memory` for legacy mode.
    - `resolveProjectMemoryDir()` + `ensureProjectMemoryStore()` create the unified store and **import the global vault shared memory once** (never overwriting an existing project store).
    - All `memory` CLI commands accept `--project <path>` (default cwd) and operate on the current project's unified folder when a root is configured; legacy global-vault behavior is unchanged when no root is set.
    - New `memory show` command prints the whole unified store (AGENT_MEMORY.md + shared entries + blackboard + ACL + folder path).
    - macOS app reads `shared-memory.json` from the project's unified folder first, then falls back to the vault; the Memory Root card shows the current project's unified folder path.
  - **Verification**: `npx tsc --noEmit` clean; `npm test` 62/62 pass (13 project-memory tests incl. unified store, one-time migration, memoryDir redirection); `swiftc -target arm64-apple-macos13.0` clean; CLI end-to-end tested (init → write → list → show, all files in one folder).
### 🔹 [2026-12-05T02:18:00.000Z] @DeepSeek-Harness (lead + swift-memroot)
- **Summary**: Added the **Centralized Project Memory Root** feature — the user picks one main folder, and every project gets a sub-folder named after it holding that project's `AGENT_MEMORY.md` + `meta.json`; the project root keeps a symlink and injected rules reference the absolute central path.
  - **Files Touched**: `memory_root_proposal.txt` (new), `src/core/{types,config,project_memory}.ts`, `src/commands/memory.ts`, `src/bin.ts`, `test/project_memory.test.ts`, `macos/AgentHub/{DaemonClient,Views,Localization}.swift`, `README.md`
  - **Key Decisions**:
    - **No default root**: `memoryRootPath` stays undefined until the user explicitly chooses. CLI refuses `memory project init` with an actionable error; the macOS app forces a native `NSOpenPanel` folder picker on first memory access.
    - **Layout**: `<root>/<sanitizedProjectName>/{AGENT_MEMORY.md, meta.json}`. Project names are sanitized (no separators/`..`/NUL) and basename collisions get a 6-char path hash suffix (`app-1a2b3c`).
    - **Compatibility**: project root gets a symlink `AGENT_MEMORY.md` → central file (pointer stub fallback if symlinks unavailable); existing real memory is copied into the root with a `.bak` backup before replacement; injected agent rules also mention the absolute central path.
    - **CLI**: `memory root` / `memory root set <path>` / `memory projects`; `memory project init|log|read` now require a configured root.
    - **App**: `DaemonClient` reads/writes `memoryRootPath` in `~/.config/skillmcpsync/config.json` (preserving other keys, atomic write), `selectMemoryRoot()` via NSOpenPanel, `ensureMemoryRoot()` force-picker, `listMemoryProjects()`, central-aware `refreshProjectMemory`/`saveProjectMemoryRaw`/`logProjectAction`; `ProjectMemoryView` shows a Memory Root card.
  - **Verification**: `npx tsc --noEmit` clean; `npm test` 58/58 pass (9 project-memory tests incl. centralized root, migration, collision, config round-trip); `swiftc -target arm64-apple-macos13.0` clean; CLI end-to-end tested (set root → init → projects → log → symlink).
### 🔹 [2026-12-05T01:57:00.000Z] @DeepSeek-Harness (lead + 4 fixer subagents)
- **Summary**: Full-repository bug audit and fix across TypeScript CLI/daemon/adapters, native macOS SwiftUI app, build/DMG packaging, and website; then repacked `dist/AgentHub.dmg`.
  - **Files Touched**: `src/adapters/{base,opencode,antigravity,claude_code,claude_desktop,cursor,windsurf}.ts`, `src/commands/{apply,sync,memory,skill}.ts`, `src/core/{vault,git,secrets,config,skill_hub}.ts`, `src/sync/{daemon,sync_manager,discovery,file_lock}.ts`, `src/bin.ts`, `macos/AgentHub/{DaemonClient,Views,Models,Localization}.swift`, `build_dmg.sh`, `site/{index.html,app.js,styles.css}`, `package.json`, `.gitignore`, `README.md`, `test/{adapters,sync_manager}.test.ts`
  - **Key Decisions**:
    - **Root cause of the broken build**: commit `00f38d0` ("Prepare project for GitHub upload") accidentally deleted `src/adapters/opencode.ts` while `registry.ts`/`index.ts` still imported it, making HEAD unbuildable and failing 3 test files. Restored and committed separately (`9fb23c3`).
    - **Security**: daemon now binds 127.0.0.1 with no wildcard CORS and requires a per-run bearer token (raw string, mode 0600, `~/.config/skillmcpsync/daemon-token`) on all POST endpoints; secrets are tokenized before persisting; memory read-modify-write is file-locked. Path traversal rejected in vault/adapter skill writes and `skill add/remove`.
    - **Data safety**: adapters abort instead of overwriting malformed configs with `{}`; config/vault writes are atomic (temp + rename); `FileLock` only releases/expires locks it owns or whose PID is dead; skill-hub redirect harvests all dirs before deleting; broadcast sends tokenized servers.
    - **Correctness**: fixed ignored `--no-backup/--no-push/--no-pull/--no-rules` (Commander sets `opts.X=false`), git spawn-failure status and missing-upstream ahead count, `.jsonc` comment preservation, Claude Desktop remote MCP round-trip, env unescape, `parseAsync`, memory `--version` validation.
    - **macOS app**: sync watchdog + `defer isSyncing=false`, JSONC parsing, daemon connection status, real error reporting for memory/directive writes, consistent MCP toggles, path/security fixes, `onChange(of:perform:)` for macOS 13 compatibility.
    - **Packaging**: universal binary (arm64+x86_64 via `lipo`), macOS 13.0 target, generated `AppIcon.icns`, ad-hoc codesign, `hdiutil verify`, bundled-CLI smoke test, source maps excluded, cleanup trap. DMG verified and mount-tested.
  - **Verification**: `npx tsc --noEmit` clean; `npm test` 52/52 pass; `swiftc -target arm64-apple-macos13.0` clean; `./build_dmg.sh` exit 0 producing a 2.8 MB universal DMG.
### 🔹 [2026-11-14T15:28:30.000Z] @Antigravity
- **Summary**: Replaced lossy N×M UTF-8 skill copy sync with a Canonical Skill Hub (`~/AgentHub/skills`) + native directory symlinks, official JSON skill manifests, and progressive-disclosure Cursor/Windsurf skill bridges
  - **Files Touched**: `skill_hub_sync_proposal.txt`, `src/core/skill_hub.ts`, `src/core/vault.ts`, `src/adapters/{base,antigravity,claude_code,opencode,cursor,windsurf}.ts`, `src/commands/{export,apply,skill,status}.ts`, `src/sync/sync_manager.ts`, `src/index.ts`, `macos/AgentHub/DaemonClient.swift`, `test/skill_hub.test.ts`
  - **Key Decisions**:
    - Diagnosed 6 root causes of skill sync failures: wrong Antigravity global discovery root (`~/.gemini/antigravity/skills` instead of `~/.gemini/config/`), unscanned plugin skills (`~/.gemini/config/plugins/*/skills` including `pstack`), broken symlink poisoning (`0`-byte overwrite of `animate-css/SKILL.md` + `mkdirSync` `EEXIST`), `Dirent.isDirectory()` ignoring valid symlinks, un-normalized `SKILL.md` YAML frontmatter, and missing Cursor/Windsurf bridges.
    - Consolidated all standalone skills as real directories and plugin skills as read-only symlinks inside `~/AgentHub/skills`, preserving binary assets and `chmod +x` executable scripts via `fs.cpSync(..., { dereference: true })` and auto-healing `0`-byte `SKILL.md` files.
    - Directed Claude Code (`~/.claude/skills`), OpenCode (`~/.config/opencode/skills` + `opencode.json` `skills.paths`), and `.agents` (`~/.agents/skills`) directly to `~/AgentHub/skills` for 0 ms real-time sync; registered `~/.gemini/config/skills.json` with plugin `exclude` lists so Antigravity avoids duplicate-name collisions; added `agenthub-skills.mdc` and delimited `global_rules.md` catalog bridges for Cursor and Windsurf.
    - Scoped `SecretManager.findPlaceholders` strictly to MCP server configs so JS/Bash `${...}` template literals inside skill scripts never pollute `env.template` or emit false missing-env warnings.
### 🔹 [2026-11-13T18:19:00.000Z] @Antigravity
- **Summary**: Completed full-repository bug scan and fixed bugs across TypeScript CLI/Core/Adapters/Sync/Daemon, macOS SwiftUI app, DMG bundler, and product website
  - **Files Touched**: `src/adapters/{claude_code,claude_desktop,cursor,windsurf,antigravity,opencode}.ts`, `src/utils/json.ts`, `src/core/{memory,project_memory,secrets,vault,config}.ts`, `src/commands/{memory,export,diff,skill}.ts`, `src/sync/{discovery,file_lock,sync_manager,daemon}.ts`, `src/{index,bin}.ts`, `tsup.config.ts`, `build_dmg.sh`, `macos/AgentHub/{AgentHubApp,DaemonClient,Views}.swift`, `site/app.js`, `test/*.test.ts`
  - **Key Decisions**:
    - Restored accidentally deleted `claude_code.ts` and `claude_desktop.ts`, added remote MCP URL support across Cursor/Windsurf/ClaudeCode, made `WindsurfAdapter` rule sync idempotent, and guarded skill subfile collection/writes against `.DS_Store` and path traversal.
    - Fixed `stripJsonComments` so trailing commas are stripped only outside double-quoted strings; preserved private `scratchpads` in `SharedMemoryPool` import/export; granted `system` ACL permissions; prevented `ProjectMemoryManager` and `DaemonClient.swift` from overwriting or duplicating agent rules.
    - Eliminated shell command injection in `DiscoveryEngine.checkServerHealth` via `spawnSync`, added `/api/introspect` and crash-safe JSON/ACL error handling in `SyncDaemon`, integrated `SecretManager` tokenization/resolution in `SyncManager`, and isolated `test/sync_manager.test.ts` from host `~/.config` files.
    - Fixed `tsup.config.ts` (`noExternal` + `createRequire` shim) and `build_dmg.sh` self-copy failure for standalone macOS app bundling; fixed SwiftUI `AgentHubApp` toast observation, `MemoryView` `List`-in-`ScrollView` collapse, `shared-memory.json` path/timestamp parsing, canonical `AgentHub` MCP priority, TCC-safe Terminal launch, and hardcoded `/Users/marco` paths.
### 🔹 [2026-10-26T12:50:00.000Z] @Antigravity
- **Summary**: Embedded Git tools & version rollback protocol into Master Prompt Template and Project Directives
  - **Files Touched**: `src/core/prompt_template.ts`, `src/core/project_memory.ts`, `test/prompt_template.test.ts`, `macos/AgentHub/Localization.swift`, `macos/AgentHub/DaemonClient.swift`, `macos/AgentHub/Views.swift`
  - **Key Decisions**: Enforced immediate atomic git commit on every change with explicit purpose: maximum convenience to check back versions anytime. Added Git tools commands (`git status`, `git diff`, `git log`, `git checkout / restore`) to prompt template, kickoff briefings, and app badges.
### 🔹 [2026-10-26T12:43:00.000Z] @Antigravity
- **Summary**: Implemented 6-stage feature engineering lifecycle in Master Prompt Template and Agent Directives
  - **Files Touched**: `src/core/prompt_template.ts`, `src/core/project_memory.ts`, `macos/AgentHub/Localization.swift`, `macos/AgentHub/DaemonClient.swift`, `macos/AgentHub/Views.swift`, `test/prompt_template.test.ts`
  - **Key Decisions**: Integrated product design, demo prototype evaluation, technical proposal .txt file generation, implementation, AI automated repeated testing, human verification checklist, and continuous re-testing loop on every feature modification.
### 🔹 [2026-10-26T10:55:30.000Z] @OmO
- **Summary**: Connected website repository to GitHub and Cloudflare Pages with auto-deployment
  - **Files Touched**: `AGENT_MEMORY.md`
  - **Key Decisions**: Created Git-connected Cloudflare Pages project `skillmcpsync` linked to GitHub repo `marco-crypto-debug/skillmcpsync` (branch `main`, root `/`, output dir `site`). Triggered and verified successful build & live URL (https://skillmcpsync.pages.dev).
### 🔹 [2026-10-26T10:46:07.144Z] @OmO
- **Summary**: Installed `omo-ai` globally via `bun add -g omo-ai` (v5.1.48)
  - **Files Touched**: `AGENT_MEMORY.md`
  - **Key Decisions**: Installed and verified global binary `omo` (5.1.48)
### 🔹 [2026-10-24T17:29:45.350Z] @Antigravity
- **Summary**: Implemented OpenMemory cognitive sectors and in-project AGENT_MEMORY.md rule injection
  - **Files Touched**: `src/core/project_memory.ts`, `src/bin.ts`
  - **Key Decisions**: Enforced pre-task memory inspection across all coding agents
### 🔹 [2026-10-24T17:29:36.036Z] @system
- **Summary**: Initialized project agent memory & injected cross-agent workflow rules.
- **Files Touched**: `AGENT_MEMORY.md`, `CLAUDE.md`, `.cursorrules`, `.windsurfrules`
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
- **建置與測試指令**: 每次修改後執行 `npm test` 確保無破壞性變更。
- **並行 Agent 保護**: 多個 Agent 同時作業時，修改檔案前務必重新檢查最新檔案狀態。
<!-- PROCEDURAL_END -->

---

## 🔍 4. Reflective Notes & Known Issues (反思與已知問題)
<!-- REFLECTIVE_START -->
- **已知問題與待辦事項**: 
- **已踩過的坑 (Avoid Past Mistakes)**:
  - 不要在 JSONC 字串外直接用全域正则 `replace(/,(\s*[\]}])/g, '$1')`，否則會破壞字串內的 `,}` 或 `,]`。
  - 在 macOS SwiftUI 的 `ScrollView` 內不可直接嵌套無固定高度的 `List`，否則列表高度會摺疊為 0（應改用 `LazyVStack` + `ForEach`）。
  - 測試 `sync_all_resources` 時務必隔離 `AdapterRegistry.getAll` 與 `XDG_CONFIG_HOME`，避免測試覆寫本機真實 Agent 設定。
  - 不要對目錄項目只呼叫 `Dirent.isDirectory()` 或只用 `fs.existsSync()` 判斷符號連結（斷裂 symlink 會讓 `existsSync` 回傳 `false`，隨後的 `mkdirSync` 會拋出 `EEXIST`）；務必使用 `resolveSkillDirEntry` (`lstatSync` + `statSync`)。
  - 不要將 `skills` 內容傳入 `SecretManager.findPlaceholders` 或 `resolveObject`，否則技能腳本內的 JS/Shell `${...}` 模板語法會被誤判為環境變數佔位符。
  - **不要用 `git rm`/清理指令批次刪檔**：`00f38d0` 誤刪 `src/adapters/opencode.ts` 導致 HEAD 無法建置。刪檔前務必 `grep` 全專案 import，並在 CI 加入 `npm run build` 閘門。
  - **Commander `--no-X` 旗標**：Commander 會把 `--no-backup` 設成 `opts.backup = false`，不是 `opts.noBackup`；讀錯會讓安全旗標完全失效。
  - **`spawnSync` 失敗時 `res.status` 為 `null`**：`res.status ?? 0` 會把「git 不存在/被殺」誤判為成功；必須檢查 `res.error` 並回傳非零。
  - **macOS 13 相容性**：`onChange(of:initial:_:)` 是 macOS 14+ API；若 `LSMinimumSystemVersion` 為 13.0，必須改用 `onChange(of:perform:)`。
  - **Daemon 認證**：POST 端點需 `Authorization: Bearer <token>`，token 為純文字存於 `~/.config/skillmcpsync/daemon-token`（0600）；Swift app 會讀此檔。
  - **打包驗證**：`./build_dmg.sh` 會編譯 arm64+x86_64 並 `lipo` 成 universal binary；建置後務必 `lipo -info`、`codesign -dv`、`hdiutil verify` 與掛載測試。
  - **集中式記憶主資料夾**：`memoryRootPath` 未設定前不得自動建立記憶；CLI 用 `memory root set <path>`，App 用 NSOpenPanel 強制選擇。專案根目錄的 `AGENT_MEMORY.md` 是指向 `<root>/<project>/AGENT_MEMORY.md` 的 symlink，勿直接覆寫成實體檔。
  - **統一記憶資料夾**：每個專案資料夾同時存放 `AGENT_MEMORY.md`、`shared-memory.json`、`blackboard.json`、`acl.json`、`meta.json`。`VaultManager` 的 `memoryDir` 選項負責把共享記憶導向專案資料夾；未設定 root 時才回退到 `<vault>/memory`。所有 `memory` 指令都支援 `--project <path>`。
<!-- REFLECTIVE_END -->
