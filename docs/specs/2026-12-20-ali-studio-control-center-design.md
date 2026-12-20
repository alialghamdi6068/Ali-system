# Ali Studio Control Center — Design Specification
**Date:** 2026-12-20  
**Repository:** `alialghamdi6068/Ali-system`  
**Branch:** `main`  
**Status:** Draft for user review

## 1. Goal

Turn Ali Studio from a dashboard that mainly edits selected Discord-server settings into a control center for the Ali System bot itself. The dashboard must control bot-wide behavior and system presentation consistently across every guild, while retaining guild-specific Discord resources.

This is a multi-subsystem project. Work is decomposed into independently reviewable stages; this document defines the architecture and the first implementation boundary. No existing bot features or stored data may be discarded as part of the migration.

## 2. Current-state findings

- The bot uses Discord.js v14, Node.js, and SQLite through `better-sqlite3`.
- Existing settings are stored as `settings(guild, key, value)`.
- `src/dashboard.js` exposes authenticated state, resource, overview, settings, history, backup, embed-publishing, and ticket-panel endpoints.
- The current dashboard settings endpoint reads and writes all allowed keys using a guild ID.
- Several presentation keys (for example ticket panel title/description/image/color/button label and welcome content/color) are currently guild-scoped even though the desired behavior is global.
- Resource keys (channel and role IDs such as logs, welcome, ticket staff, ticket category, suggestions, applications, and autorole) must remain guild-scoped.
- The current OAuth gate allows one configured Discord account. This access restriction must remain intact.
- SQLite currently uses WAL, foreign keys, and a busy timeout. Existing tables include settings, tickets, ticket counters, giveaways, giveaway entries, suggestions, and dashboard audit.
- The dashboard is served from `dashboard/index.html`; the bot entry point is `src/index.js`.

## 3. Approaches considered

### A. Copy global values into every guild row
Easy to retrofit, but creates drift and requires fan-out writes whenever a global setting changes.

### B. Keep all settings guild-scoped
Minimal schema change, but cannot guarantee consistent bot-wide presentation or behavior.

### C. Separate global configuration from guild resources — recommended
Store shared behavior and presentation once, and keep Discord resource bindings per guild. This is the source of truth and avoids duplicated global values.

## 4. Configuration architecture

### 4.1 Global settings
Add a dedicated global settings store, conceptually:
- `global_settings(key PRIMARY KEY, value, updated_at)`

Global settings cover:
- System enable/disable switches and shared defaults.
- Ticket panel appearance and copy, ticket button label, and ticket message templates.
- Welcome message presentation and copy.
- Shared presentation and behavior for logs, suggestions, applications, and giveaways.
- Shared command policy/configuration where a setting is genuinely bot-wide.
- Bot activity/presence configuration.

Global values are read once through a centralized configuration service and are applied consistently in every guild.

### 4.2 Guild resources
Keep guild-bound settings in the existing `settings(guild, key, value)` store, including:
- Text/category channel IDs.
- Staff/moderation/autorole role IDs.
- Any other Discord object IDs that only make sense inside one guild.
- Guild-specific destinations and routing preferences.

Guild resource values must be validated against the selected guild before saving. The UI must always display human-readable channel/role names, not require users to type IDs.

### 4.3 Explicit scope registry
Create one authoritative setting registry that defines, for every setting:
- Key and type.
- Scope: `global` or `guild`.
- Default value.
- Validation rules.
- Which subsystem consumes it.
- Whether it is editable from the dashboard.

The server must reject unknown keys and reject writes to a key through the wrong scope. Do not infer scope from the key name in scattered route handlers.

### 4.4 Backward-compatible migration
- Preserve the existing SQLite file and every existing row.
- Create the global settings table using an additive migration.
- For keys moving from guild scope to global scope, select a deterministic legacy value: use the most recently updated value if reliable timestamps exist; otherwise use the first non-empty value from a stable guild-ID ordering.
- If legacy values conflict, record the conflict in migration/audit output and choose one deterministic value; do not silently overwrite the database.
- Keep guild resource keys in their existing rows.
- After migration, global keys are no longer written back into guild rows.
- Make the migration idempotent and transactional. Keep a pre-migration backup and verify row counts/integrity before and after.
- Do not delete legacy rows during the first migration. Remove obsolete duplicates only in a separately reviewed cleanup after successful verification.

## 5. Dashboard information architecture

The UI is a control center for the bot, not a Discord server-management panel.

### Global control sections
1. **Overview:** bot connection state, latency, uptime, active systems, recent errors, and recent control changes.
2. **Systems:** ticketing, welcome, logs, giveaways, suggestions, applications, moderation utilities, and scheduled/automatic behavior. Each system exposes shared settings and an enable/disable control where supported.
3. **Appearance & messages:** shared titles, descriptions, colors, images, button labels, and message templates, with live preview before save.
4. **Commands:** inventory of supported commands, enable/disable controls where technically safe, and editable shared options. Do not promise disabling commands that Discord's registration model cannot reliably control without a corresponding registration update.
5. **Bot runtime:** presence/activity and read-only runtime health. Restart controls are out of scope unless the hosting environment exposes a safe, authenticated restart mechanism.
6. **Audit & backups:** global and guild-scoped change history, backup creation, backup download, and a guarded restore workflow.

### Per-guild resource selector
A persistent guild selector is used only for settings that bind to Discord resources. The selected guild's channel and role names populate dropdowns. Changing a guild must not change the global configuration editor.

### UI requirements
- Keep the existing dark visual direction, but improve hierarchy and reduce unnecessary navigation.
- Responsive layout for mobile and desktop.
- Lightweight transitions; no heavy animation or unnecessary client dependencies.
- Clear save state, validation errors, loading states, and success/failure feedback.
- Unsaved changes must be detectable; leaving a section with unsaved edits must warn the user.
- Preview must reflect the actual shared configuration without publishing messages automatically.

## 6. API and service boundaries

Introduce a configuration service used by both dashboard routes and bot event/command handlers:
- `getGlobal(key)` / `getAllGlobal()`
- `setGlobal(values, actor)`
- `getGuild(guildId, key)` / `getAllGuild(guildId)`
- `setGuild(guildId, values, actor)`
- `resolveConfig(guildId)` to combine global behavior with guild resource bindings.

Dashboard APIs should be scope-explicit:
- Global configuration read/write endpoints.
- Guild resource read/write endpoints.
- A guild resources endpoint for channel/role dropdown data.
- Overview/runtime endpoints.
- Audit and backup endpoints.

All write endpoints must:
- Require the existing authenticated owner session.
- Validate scope, types, lengths, colors, URLs, and guild ownership of Discord IDs.
- Apply changes only after persistence succeeds.
- Record actor, scope, changed keys, timestamp, and outcome in audit history.
- Avoid logging tokens, OAuth secrets, or other credentials.

## 7. Runtime behavior

- Bot handlers must obtain presentation and shared behavior from the centralized configuration service rather than reading old guild-scoped presentation keys directly.
- Guild routing and role checks must continue to use the selected guild's resource settings.
- Global system switches must affect every guild consistently.
- Configuration changes should take effect without requiring a bot restart where Discord.js supports safe live updates.
- If an update cannot be applied live, the dashboard must say so and explain the required action; it must not claim success prematurely.

## 8. Security and data protection

- Preserve the existing single-account OAuth allowlist and session protections.
- Keep secrets in environment variables; never expose them through dashboard APIs or UI.
- Validate every guild/channel/role relationship server-side; never trust client-provided IDs.
- Protect state-changing endpoints against cross-site request forgery using session-bound request validation.
- Restrict uploads by size, MIME type, and file signature; use generated filenames.
- Backups and restores must use SQLite's backup API and integrity checks.
- Restore must require an explicit confirmation step and create a fresh backup immediately before replacing live data.
- Never run destructive SQL or clear existing user data as part of ordinary settings changes.

## 9. Error handling and observability

- Return consistent JSON errors with safe user-facing messages.
- Log detailed internal errors server-side without secrets.
- Audit successful and failed configuration mutations.
- Surface bot connectivity, ping, uptime, and recent operational errors as read-only diagnostics.
- If Discord resources disappear or permissions change, show the resource as invalid and preserve the saved configuration until the owner chooses a replacement.

## 10. Testing and acceptance criteria

### Configuration and migration
- Migration preserves all existing tables and records.
- Migration can run repeatedly without duplicating or corrupting data.
- Conflicting legacy global values are resolved deterministically and reported.
- Global settings return the same values regardless of selected guild.
- Guild resources remain different and isolated between guilds.
- Wrong-scope and unknown-key writes are rejected.

### Runtime
- Ticket and welcome presentation is identical across guilds when global settings are the same.
- Each guild sends those messages to its own configured destination.
- Guild-specific staff roles and categories remain isolated.
- Global switches consistently enable/disable the selected system across guilds.
- Live-apply failures are visible and do not report false success.

### Dashboard
- All sections load with the authenticated owner session only.
- Dropdowns show current guild channel/role names.
- Mobile and desktop layouts remain usable.
- Preview does not publish to Discord.
- Audit entries identify scope and changed keys.
- Backup/restore paths are tested against a disposable database copy before use on production data.

## 11. Delivery decomposition

This project is too broad for one safe implementation pass. Deliver it in stages:

1. **Stage 1 — Configuration foundation (first implementation plan):** setting registry, global store, migration, configuration service, scope-explicit APIs, and focused tests. Keep the existing UI operational during this stage.
2. **Stage 2 — Bot systems integration:** migrate each event/command subsystem to the configuration service, starting with tickets and welcome, then logs, suggestions, applications, giveaways, and moderation.
3. **Stage 3 — Ali Studio control-center UI:** replace the current settings-centric navigation with the global control sections and per-guild resource selector.
4. **Stage 4 — Runtime, audit, and operational controls:** health diagnostics, expanded audit views, safe backup/restore, and any host-supported operational actions.

Each stage gets its own implementation plan, verification, and review. No repository or branch renaming. Work only on `main` unless the owner explicitly changes that constraint.

## 12. Non-goals and safeguards

- This is not a dashboard for editing arbitrary Discord server roles, channels, or server configuration.
- Do not add Android/WebView packaging.
- Do not introduce a second database or move away from the existing SQLite file.
- Do not reset, replace, or delete existing production data.
- Do not expose bot tokens or OAuth secrets.
- Do not add unrelated features or refactor unrelated bot systems.
- Do not claim production verification without running the relevant tests and observing the actual host/runtime result.
