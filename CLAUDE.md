# yt-dlp interface (Obsidian plugin) — standing rules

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
   and the search results both come from that registry. On Obsidian 1.13+ the same registry becomes
   native settings pages (`src/settings/nativeSettings.ts`), so a setting also appears in Obsidian's own
   settings search; older versions use the classic tab (`display()`).

## Layout

- `src/main.ts` — plugin entry; wires services together. `src/commands.ts`, `src/noteCommands.ts`,
  `src/fillTitlesCommand.ts` — commands.
- `src/core/` — pure, tested logic (no `obsidian` imports, no side effects at import): settings model,
  settings search, versions, tool candidates, GitHub assets/checksums, argument builder, presets,
  progress parsing, jobs, file names, time codes, URLs, templates, SRT cleanup, ffmpeg args, hosts
  line model, library, offline block, ranges.
- `src/process/` — process spawning and process-tree killing (Node APIs only).
- `src/tools/` — tool detection, GitHub client, downloader, zip reader, installer, update service.
- `src/download/` — queue, engine (info, run, post-process, place files), service (entry point for
  every download), post-processors (subtitles, GIF), note integration, library, search.
- `src/hosts/` — hosts-file service (backup, elevated write, verify) and controller (groups,
  temporary unblock, status bar, menus); Windows only.
- `src/player/` — stream resolution, the media player, Reading view / Live Preview / offline block.
- `src/settings/` — categories, declarative registry, setting builders (`controls.ts`), definitions
  per category, the settings tab with search.
- `src/tutorial/` — tutorial engine and one file per tutorial in `tutorials/`.
- `src/ui/` — panel and tabs (`view/`), modals, menus, status bar, hosts manager UI.
- `tests/` — `*.test.ts`; `tests/support/` has the Obsidian stub and the loader hook.

## Extension points (use these instead of editing callers)

- New setting → its category file in `src/settings/definitions/` (and `DEFAULT_SETTINGS`).
- New panel tab → `registerTab()`; Download tab additions → `FORM_SECTIONS`, `BANNERS`.
- Right-click items → `MENU_EXTENSIONS`; before-queue checks → `downloads.preflights`;
  after-download steps → `downloads.onDone` / `onFinishedAny`; file post-processing →
  `downloads.engine.postProcessors`.
- New tutorial → `src/tutorial/tutorials/` + `index.ts` (tests check its targets exist).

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
