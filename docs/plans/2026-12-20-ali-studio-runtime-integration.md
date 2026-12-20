# Ali Studio Runtime Integration Plan

**Goal:** Make shared presentation and presence settings take effect across every connected guild while keeping Discord resource bindings guild-specific.

**Scope:** This stage migrates existing runtime consumers only. It does not redesign the dashboard UI or add new bot systems.

## Changes
- Read activity text/type/status from the global configuration service.
- Read welcome embed title, description, color, and image globally; continue routing the welcome event to each guild's own `welcome` channel and applying its own `autorole`.
- Read ticket title, description, color, image, and button label globally; continue using each guild's own ticket category and staff role.
- Read ticket panel appearance and button label globally in both slash-command and dashboard publishing paths.
- Apply presence changes immediately after global settings are saved.
- Keep the existing `/api/settings` compatibility route and split writes by registry scope.

## Safety
- No legacy rows are deleted or rewritten.
- No global values are copied into guild settings.
- No guild resource ID is moved into global storage.
- Validate with GitHub Actions: `npm test` and existing Node syntax checks.
