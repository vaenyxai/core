# Vaenyx Project Instructions

## Identity

- Vaenyx is a self-hosted, local-first household AI application: React/Vite web
  (`apps/web`) + Fastify server (`apps/server`) + TypeBox contracts
  (`packages/contracts`) + SQLite.
- Repository: public. AI: yes. PWA: no. Uses MSAL: no. Deploy target: the local
  self-restarting Windows service, not a cloud web host.
- The real local production instance runs on `127.0.0.1:3000` under the SYSTEM
  watchdog. Node.js 24+ and npm 11+ are required.
- Code is MIT-licensed, but the Vaenyx name and brand assets are not; follow
  `LICENSE`, `TRADEMARKS.md`, and `docs/legal/trademark-policy.md`.

## Read First

- Read only what the task needs; this section is navigation, not an instruction
  to load every document.
- Product behavior: the relevant part of `docs/user-manual.md`, its Chinese
  twin, and the matching implementation. Release intent: the current entry in
  `CHANGELOG.md`. Setup/operations: `README.md` and the relevant `Vaenyx-*.cmd`
  or `scripts/` file.
- Legal/consent UI work: `docs/legal/in-app-disclaimers.md` plus the exact
  English/Chinese implementation in `apps/web/src/i18n.tsx`.
- Architecture or capability work: inspect the directly affected module and
  its tests before changing it. A task-specific private design document may be
  read only when Oskar explicitly authorizes that exact file.

## Current Snapshot

- Latest formal release: `v0.4.14.0` (verified 2026-10-31 by tag, changelog and
  published GitHub Release); source may carry a later `-dev` internal build.
- Updates are transactional: verified code/database snapshots and candidate
  migration, startup, integrity, foreign-key and health checks gate the switch;
  failure or interruption restores the old code/data pair.
- `userdata/` is the Owner's private instance state: database, WAL/SHM,
  library, backups, update state and logs. It is gitignored and is never a test
  fixture or source of repository facts.

## Hard Rules

- Never inspect `userdata/` contents, any `.env`, or the active Windows user's
  profile. Audited backup/update/deploy scripts may operate on `userdata/`
  without exposing its contents; never request direct-read access.
- Never commit credentials, tokens, real personal
  paths, logs, Owner content, database material, or real user data.
- Port 3000 and live `main` are protected during coding: use an isolated
  worktree/data directory and test mode. After a checked DEV commit is pushed
  to current `main`, only `scripts/Vaenyx-Deploy-Dev.ps1` may back up, stop,
  build, restart and health-probe the local instance; no manual substitute.
- Code and an approved design document disagreeing is a hard stop: report the
  exact divergence and let Oskar decide which is wrong. An unwritten design
  question is a question, not a finding. Review conclusions stay in chat, not
  in this public repository.
- Legal/consent UI wording comes verbatim from
  `docs/legal/in-app-disclaimers.md` in both languages. Never claim that
  "nothing leaves your device"; the configured model backend may be remote.
- Do not modify operative files under `docs/legal/` unless the task explicitly
  names legal-copy work. Do not copy private handoffs, Owner data, or internal
  strategy into this repository.

## Architecture And Data Boundaries

- The server binds to `127.0.0.1` only; never widen the bind address. Windows
  entry points are the root `Vaenyx-*.cmd` files.
- SQLite is the single authority for instance state. Treat `vaenyx.db`,
  `vaenyx.db-wal`, and `vaenyx.db-shm` as one family. Never copy an open
  database with ordinary filesystem copy, never place it in OneDrive, and
  never use live `userdata` for tests.
- Applied migration files are immutable. Add a new numbered migration instead.
  Update migrations run only on a candidate database behind the global
  instance/update/restore lock; commit only after database-backed health passes.
- Backups use SQLite's online backup API. Restores and update switches require
  exclusive ownership and must retain rollback material until restored startup
  health succeeds.
- **Visual Output Leads.** When a feature has a visual result, make it the most
  prominent output and let text support it; pure-text features may stay text.
- **Never Decide Silently.** Ambiguous product choices require a large,
  unmissable chooser rather than a guess.
- **Dot Points, Never Walls.** Model-generated user-facing text uses short,
  one-per-line points; prompts producing that text say so explicitly.
- **The Owner-Selected Model Drives Capabilities.** A capability uses the model
  selected for its provider in Settings → Models; a pinned default applies only
  when none is selected. If the chosen model cannot do the job, fail aloud with
  the provider's words and never silently substitute another model.

## Commands

- Install: `npm ci`.
- Development (only in an isolated checkout): `npm run dev`.
- Required gate: `npm run check`.
- Focused operational checks: `npm run test:production`, `npm run test:ops`,
  and Windows transactional-update rehearsal `npm run test:update:windows`.
- After editing either translation twin, update both and run
  `node scripts/Vaenyx-Check-Translations.mjs --write`.
- When dependencies change, regenerate the shipped licence manifest with
  `npm run licenses`.
- Before completing each code/behavior task, run `scripts/Vaenyx-Prepare-Dev.ps1`;
  after check, commit(s), merge and push, run `scripts/Vaenyx-Deploy-Dev.ps1`.
- Formal release automation is `scripts/Vaenyx-Release.ps1`; only the exact
  Owner instruction `发布正式版` authorizes its `-OwnerApproval RELEASE` gate.

## Verification And Release

- `npm run check` must pass before every commit; it covers naming,
  architecture, translations, lint, typecheck, tests, and build. Run it in an
  isolated worktree when the main checkout serves production.
- English/Chinese documentation pairs are enforced by
  `docs/translation-pairs.json`. Change both twins in one commit and re-record
  the pair. `docs/user-manual.md` is authoritative and appears in Settings →
  Manual; any described feature change updates it, `docs/user-manual.zh.md`,
  and their version lines in the same commit.
- Dependency changes also update `THIRD_PARTY_LICENSES.md`.
- Before commit, inspect `git status --short` and `git diff --cached`; confirm
  the staged set contains no secret, token, personal path, or user data. Add
  only named files, never `git add .` or `git add -A`.
- `apps/server/src/config.ts` is the version source. Each completed code or
  behavior task is one local internal build: bump only the fourth segment and
  keep `-dev`, then check, commit/push, deploy and verify it. DEV builds never
  get a tag, GitHub Release, website update or public download.
- Discussion, `做完`, `部署`, `发布闭环`, or website wording is not formal-release
  permission. Only a direct `发布正式版` promotes the tested DEV series: bump the
  third segment, reset the fourth to `0`, remove `-dev`, write What's New, then
  create the tag/GitHub Release and verify website downloads.

## Multi-Agent Conflict Hotspots

- Before any write, run `git status --porcelain`,
  `git worktree list --porcelain`, `git log --all --not main --oneline`, and
  `git fetch origin`; compare local/main/remote before committing and pushing.
- Hard-stop on unfinished or overlapping work. Report the owner/branch,
  overlapping files or interface, risk, recommended resolution, and the exact
  condition needed to resume; never absorb another session's work silently.
- Mandatory isolated-lane hotspots: migrations/schema, auth/security, shared
  contracts, config/version, updater/restore/backup, launchers/service files,
  dependencies, legal copy, release workflow, and Shared Rulesets.
- Parallel writers require separate worktrees under
  `C:\worktrees\core-<agent>-<task>`. Remove the worktree after merge. Remote
  changes touching the same files are a hard stop; non-overlapping changes may
  be rebased only from a clean tree and then retested.

## Shared Rulesets

<!-- SHARED-RULESET:AI-CONNECT VERSION:13 UPDATED:2026-12-27 -->
适用有用户或获授权管理者可见 AI 设置的 App。完整规范见 `~/.codex/AGENTS-AI-CONNECT.md` v13。缺册时只做与本节相容的小修。仅后台 AI 或无 AI 不新增页面。

- **入口**。右上齿轮 → Settings → 左侧 AI Settings，同页保留账号、返回和权限。手机可用选择器。顶部等宽 Connection 默认在前，Assign 在后。仅连接时不造任务。移除 Usage、统计及重复工具，保留预算、暂停、审计、账本与去重。
- **Connection**。只列实际支持的 1 Vaenyx → 2 API → 3 Local Models，管理连接和状态。按用户、App、公司、设备与工作区隔离。配对、检查、重配、断开按实际支持，重配失败保留旧连接。每厂商每授权范围一份凭据，换 Key 和断开就近操作。连接检查与能力测试分开。个人订阅不得共享给客户。
- **Assign**。按真实任务编号，Primary 与可选 Secondary 分行，左起角色、型号及等级和来源、状态与时间、右侧 Clear / Test / Change。主用留空 Clear，未配备用显示 None 和 Choose。Choose、Change、Cancel 同宽右对齐，Test & Save 右缘对齐 Test。Clear、Disconnect 红色描边。行内编辑不移列。旧设置和跟随关系保留，不强制显示 Main 或 Follow Main。
- **选择与证据**。保留连接、来源、服务方、型号和适用等级各层，单项也预填。改上级重算下级，只用实际目录。Test 测原设置，Test & Save 以虚构样本走实际路径，成功才保存，失败保留旧值。按身份、范围、任务、角色、连接、凭据版本、能力、型号、等级、路径和时间分别记录主备结果。变更使失配证据失效，不静默换型或清空草稿。
- **备用与费用**。仅主用明确未启动或被拒、备用授权与测试有效且预算和隐私允许时最多切换一次。付费或跨边界先确认。取消、越权、超预算或结果未知时不自动重试。标明 Secondary 与实际型号，保留人工确认。费用、额度、隐私与失败可见，未知明确标注。禁止泄露凭据、重复扣费或扩大权限。
- **批量**。多任务兼容才在首项右侧放 Apply To All，先确认范围及影响。逐项逐角色验证和保存，左侧显示进度与下一项。成功回读一次核对后显示 Done，失败指出停止位置与已保存项，未知不重发。
- **验收**。沿用产品主题，单列紧凑，触控至少 44px，状态有文字。隔离测试明暗、手机、桌面、长型号、双语、键盘和读屏、过期授权、跨账号、重试、主备与费用门禁。保留现有 SDK、权限与凭据，不用真实客户数据、不发真实邮件、不调用付费模型。

## Known Hazards

- Unknown capability names in a manifest must **refuse to run**. This is
  deliberately the opposite of `routine.json`, where unknown fields are
  silently discarded. "Correcting" either behavior without reading its design
  reverses an intentional boundary.
- A clean `vaenyx.db` file is not the whole database while WAL mode is active;
  separating it from `-wal`/`-shm` can lose committed user data.
- A candidate update may migrate only its isolated database. Opening or
  migrating live `userdata` during validation defeats rollback.
- The first update that installed `v0.4.11.0` was executed by the older updater;
  that release intentionally contained no new migration. Transactional update
  protection governs updates launched by `v0.4.11.0` and later.
- The main checkout may look idle while it is serving production. Never infer
  that port 3000 or its files are safe to touch from Git status alone.

## Documentation Map

- Product operation and user-visible behavior: `docs/user-manual.md`
  (authoritative) + `docs/user-manual.zh.md`.
- Release history and What's New: `CHANGELOG.md`; current code version:
  `apps/server/src/config.ts`.
- Setup and deployment facts: `README.md`, root `Vaenyx-*.cmd`, and the directly
  relevant script under `scripts/`.
- Translation pairing state: `docs/translation-pairs.json`.
- Operative legal text and exact UI copy: `docs/legal/`; do not infer product
  architecture from legal wording.
- Code-level architecture: the affected module and its tests. Private design
  documents may clarify intent when explicitly authorized, but are never copied
  here and private handoffs never become permanent project documentation.
