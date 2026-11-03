# yt-dlp Obsidian plugin — standing rules

These rules apply to every change in this repo, by anyone (human or AI).

1. **Check before you build.** Before building any requested feature, search the codebase and decide
   whether it **already exists**, is an **improvement** to something existing, or is **genuinely new**.
   Extend or improve the existing implementation instead of creating a duplicate. State which of the
   three it is in the commit message (`Kind: existing | improvement | new`).
2. **Every new or changed feature gets, or updates, its interactive tutorial** (`src/tutorial/tutorials/`).
   A feature is not done until its tutorial is done. Bump the tutorial's `version` when the feature
   changes so users are offered it again.
3. **No shell, ever.** Spawn every executable with `child_process.spawn(exe, argsArray, { shell: false })`
   (use `src/process/run.ts`). Never interpolate a URL, file name, host name or any user text into a
   command string.
4. **Pure logic lives in modules that don't import `obsidian`**, and has unit tests in `tests/`.
   Pure modules: everything under `src/core/`. Tests run with `npm test` (Node's built-in test runner,
   TypeScript via Node type stripping — use only erasable syntax: no `enum`, no `namespace`,
   no constructor parameter properties; import with explicit `.ts` extensions).
5. **Keep the settings search index in sync.** Every setting is registered exactly once in
   `src/settings/definitions/` with its category, name, description and keywords. The category view
   and the search results both come from that registry.

## Layout

- `src/main.ts` — plugin entry; wires services together.
- `src/core/` — pure, tested logic (no `obsidian` imports, no side effects at import).
- `src/process/` — process spawning and process-tree killing (Node APIs only).
- `src/tools/` — tool detection, versions, installers.
- `src/settings/` — settings model, declarative registry, settings tab with categories + search.
- `src/tutorial/` — tutorial engine and tutorial definitions.
- `src/ui/` — views, modals, menus.
- `tests/` — `*.test.ts` for the pure modules.

## Conventions

- UI text is English and sentence case. No default hotkeys.
- No `innerHTML` with untrusted data — build DOM with `createEl`/`createDiv`/`setText`.
- Register every listener with `registerEvent` / `registerDomEvent` / `register` so it is cleaned up.
- Log through `src/core/log.ts` (`log.debug` is silent unless debug logging is on). No `console.log`.
- On Windows run yt-dlp with `PYTHONIOENCODING=utf-8` so non-ASCII titles and paths survive.
- Cancelling a process kills the whole tree (`taskkill /PID <pid> /T /F` on Windows).

## Commands

- `npm run dev` — watch build into `main.js` (this folder is the live plugin folder; reload the plugin in Obsidian).
- `npm run build` — typecheck + production build.
- `npm test` — unit tests.

## Commits

Authored by Kfir. Code written by Claude carries `Co-Authored-By: Claude <noreply@anthropic.com>`
(use the exact attribution line provided by the session). No other contributors.
