# Ali Studio Configuration Foundation Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a safe, centralized configuration foundation that stores bot-wide settings once and keeps Discord resource bindings isolated per guild without losing existing SQLite data.

**Architecture:** Add a registry-driven configuration service over the existing better-sqlite3 database. An additive, transactional migration moves only the explicitly classified global keys into `global_settings`, preserves all legacy rows, and records deterministic conflict decisions. Add scope-explicit dashboard APIs while retaining the current settings API as a compatibility adapter until runtime consumers and the UI are migrated in later stages.

**Tech Stack:** Node.js CommonJS, better-sqlite3, built-in `node:test`, Discord.js v14, existing HTTP dashboard.

## Global Constraints

- Work only in `alialghamdi6068/Ali-system` on `main`; do not rename repositories or branches.
- Keep the existing SQLite database file and all existing tables and records. Do not reset, replace, or delete production data.
- Do not add another database or Android/WebView packaging.
- Preserve the current Discord OAuth owner allowlist and session behavior; never expose bot tokens or OAuth secrets.
- Keep Discord channel and role IDs guild-scoped and validate that each selected resource belongs to the selected guild.
- Shared presentation and behavior settings must have one global source of truth; do not fan-out global values into guild rows.
- Do not migrate runtime event/command consumers or redesign the dashboard UI in this stage. Those belong to later stages.
- Do not claim production verification without running tests and observing the actual host/runtime result.

---

### Task 1: Registry-driven configuration service

**Files:**
- Create: `src/configuration.js`
- Test: `test/configuration.test.js`
- Modify: `src/index.js` (database initialization and existing get/set adapter only)

**Interfaces:**
- `createConfigurationService({ db, logger })` returns:
  - `getGlobal(key)`, `getAllGlobal()`
  - `setGlobal(values, actor)`
  - `getGuild(guildId, key)`, `getAllGuild(guildId)`
  - `setGuild(guildId, values, actor)`
  - `resolveConfig(guildId)`
  - `migrateLegacySettings()`
- Export `SETTING_REGISTRY` with each supported key's `scope`, `type`, `defaultValue`, `editable`, and validator metadata.
- Global keys: `activity_text`, `activity_type`, `activity_status`, `welcome_title`, `welcome_description`, `welcome_image`, `welcome_color`, `ticket_panel_title`, `ticket_panel_description`, `ticket_panel_image`, `ticket_panel_color`, `ticket_title`, `ticket_description`, `ticket_image`, `ticket_color`, `ticket_button_label`.
- Guild keys: `ticketcategory`, `ticketstaff`, `modrole`, `logs`, `suggestions`, `applications`, `welcome`, `autorole`.
- Unknown keys and writes through the wrong scope are rejected. Keep validation behavior aligned with the current dashboard rules; validate guild resource ownership at the dashboard boundary where Discord cache data is available.
- `resolveConfig(guildId)` returns one object with global values plus that guild's resource values; guild resource keys take precedence only for their own distinct keys.

- [ ] **Step 1: Add focused failing tests**

Create an in-memory SQLite fixture with the current `settings(guild,key,value)` schema. Assert registry scope for every currently allowed key, global and guild reads/writes, defaults, unknown-key rejection, wrong-scope rejection, and `resolveConfig` isolation for two guild IDs.

- [ ] **Step 2: Verify the relevant failure**

Run: `npm test`

Expected: the new configuration tests fail because `src/configuration.js` and its service do not exist yet; existing tests, if any, remain discoverable by Node's test runner.

- [ ] **Step 3: Implement the minimum service**

Implement the registry and prepared-statement-backed service. Use a transaction for each multi-key write so a failed value does not leave a partial update. Store global values in `global_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL`; store guild values in the existing `settings` table. Use actor metadata only in audit records; never persist credentials in configuration values.

- [ ] **Step 4: Verify the focused pass**

Run: `npm test`

Expected: all new registry, scope, default, write-atomicity, and two-guild isolation tests pass.

- [ ] **Step 5: Run the affected integration check**

Run: `node --check src/configuration.js && node --check src/index.js`

Expected: both files parse successfully and the existing `get(guildId,key)` / `set(guildId,key,value)` adapters continue to behave as guild-scoped accessors until runtime migration in Stage 2.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/configuration.js src/index.js test/configuration.test.js
git commit -m "feat: add scoped configuration service"
```

### Task 2: Additive legacy migration and conflict reporting

**Files:**
- Modify: `src/configuration.js`
- Test: `test/configuration-migration.test.js`
- Modify: `src/index.js` (run migration after opening the existing database and before starting the dashboard)

**Interfaces:**
- `migrateLegacySettings()` returns `{ migratedKeys, conflicts, preservedRows }`.
- Migration audit rows use the existing `dashboard_audit` table when it exists; otherwise store migration conflict records in a dedicated `configuration_migrations` table created additively. No legacy row is deleted or rewritten in this stage.

- [ ] **Step 1: Add focused failing tests**

Test an empty database, one-guild legacy values, multiple guilds with identical global values, conflicting global values, null/empty legacy values, and repeated execution. Assert global key selection uses the latest reliable `updated_at` only if that column exists; otherwise it selects the first non-empty value after stable ascending guild-ID ordering. Assert every original `settings` row remains byte-for-byte unchanged.

- [ ] **Step 2: Verify the relevant failure**

Run: `node --test test/configuration-migration.test.js`

Expected: migration tests fail because the migration routine and conflict ledger do not yet exist.

- [ ] **Step 3: Implement the transactional migration**

Create `global_settings` and the migration ledger with `CREATE TABLE IF NOT EXISTS`. In one SQLite transaction, inspect legacy rows for the registry's global keys, select one deterministic non-empty value per key, write it once, record every conflicting key with the selected guild and competing guild IDs, and mark the migration version complete. Leave every original row untouched. If the transaction fails, roll back all migration writes.

- [ ] **Step 4: Verify the focused pass**

Run: `node --test test/configuration-migration.test.js`

Expected: the migration is repeatable, conflicts are reproducible and visible, and original guild rows are unchanged after both first and subsequent runs.

- [ ] **Step 5: Run the affected integration check**

Run: `npm test && node --check src/index.js`

Expected: all tests pass; startup invokes the migration before dashboard routes are registered, and a migration failure prevents configuration writes rather than silently continuing with a partial schema.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/configuration.js src/index.js test/configuration-migration.test.js
git commit -m "feat: migrate shared settings safely"
```

### Task 3: Scope-explicit dashboard APIs with compatibility

**Files:**
- Modify: `src/dashboard.js`
- Test: `test/dashboard-configuration.test.js`
- Modify: `src/index.js` (pass the configuration service to `startDashboard`)

**Interfaces:**
- Extend `startDashboard({ client, get, set, db, configuration, applySettings, logger })`.
- Add authenticated endpoints:
  - `GET /api/config/global` → `{ settings }`
  - `POST /api/config/global` body `{ settings }` → `{ ok:true }`
  - `GET /api/config/guild?guild=...` → `{ settings }`
  - `POST /api/config/guild` body `{ guildId, settings }` → `{ ok:true }`
- Keep `GET /api/settings?guild=...` and `POST /api/settings` operational as a compatibility adapter. It returns the merged view; writes are split by the registry scope, with guild IDs checked against the bot's guild cache.
- Audit each write with actor, scope, changed keys, timestamp, and outcome. Never include setting values that may contain private content in the audit details.

- [ ] **Step 1: Add focused failing tests**

Test unauthenticated rejection, global values shared across two guild selections, guild resources remaining isolated, wrong-scope and unknown-key rejection, invalid guild/channel/role IDs, atomic multi-key saves, audit scope/key metadata, and compatibility endpoint behavior.

- [ ] **Step 2: Verify the relevant failure**

Run: `node --test test/dashboard-configuration.test.js`

Expected: tests fail because the scope-explicit routes and configuration dependency are not implemented.

- [ ] **Step 3: Implement the routes**

Add the four routes without changing OAuth handling. Reuse the current channel/role cache ownership checks for guild resources. Apply writes only after the service transaction succeeds. Keep the compatibility route's response shape expected by the current UI; split writes according to `SETTING_REGISTRY`. Ensure failed validation or persistence produces a safe JSON error and no success audit entry.

- [ ] **Step 4: Verify the focused pass**

Run: `node --test test/dashboard-configuration.test.js`

Expected: authenticated scope tests pass; global settings are identical regardless of guild selection; resource values differ by guild; failed requests do not modify SQLite.

- [ ] **Step 5: Run the affected integration check**

Run: `npm test && node --check src/dashboard.js`

Expected: all test suites pass and existing dashboard endpoints remain registered with their current response contracts.

- [ ] **Step 6: Commit the passing deliverable**

```bash
git add src/dashboard.js src/index.js test/dashboard-configuration.test.js
git commit -m "feat: expose global and guild config APIs"
```

## Unresolved product decisions

- For a key with conflicting legacy values and no trustworthy per-row update timestamp, the migration uses the deterministic first non-empty value by ascending guild ID and records the conflict. Confirm whether that deterministic rule is acceptable before running the migration against the production database.
- Stage 1 persists global configuration but does not switch event/command consumers to it; tickets, welcome, and other runtime systems are migrated in Stage 2. The existing dashboard compatibility endpoint remains available during this transition.
- The current dashboard's single settings page remains unchanged in Stage 1; the global control-center UI is Stage 3.
