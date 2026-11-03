# Community plugin submission checklist

Everything Obsidian's review asks for, and where this plugin stands. Tick the open items before
opening the pull request.

## Repository

- [x] Public GitHub repo: `kfirgumay2005-hash/ytdlpinterface` (create it and push `main`).
- [x] `README.md` explains what the plugin does, how to use it, and discloses network use.
- [x] `LICENSE` (MIT, © Kfir Harel Gumai).
- [x] `manifest.json` in the repo root.
- [ ] At least one screenshot in `docs/screenshots/` and referenced in the README (placeholders are there).

## manifest.json

- [x] `id`: `ytdlpinterface` — lowercase, letters/digits/dashes, doesn't contain "obsidian", doesn't end with "plugin", and no other community plugin uses it (checked against `community-plugins.json`).
- [x] `name`: `yt-dlp interface` — no "Obsidian" in the name.
- [x] `description`: under 250 characters, ends with a period, doesn't start with "This plugin", no "Obsidian".
- [x] `author`: Kfir Harel Gumai; `authorUrl`: https://github.com/kfirgumay2005-hash
- [x] `isDesktopOnly: true` (uses Node and Electron APIs: child processes, file system).
- [x] `minAppVersion`: 1.7.2 (uses `onUserEnable`; everything else is older API).
- [ ] Optional `fundingUrl`.

## Releases

- [x] GitHub Action builds and creates a **draft** release on a tag with no `v` prefix (e.g. `0.1.0`), attaching `main.js`, `manifest.json`, `styles.css`.
- [x] The tag must equal `manifest.json` → `version`; the workflow checks this and `versions.json`.
- [ ] Bump with `npm version 0.1.1` (updates `manifest.json` and `versions.json`), `git push --follow-tags`, then publish the draft release.

## Code guidelines (Obsidian's review)

- [x] No `innerHTML` / `outerHTML` / `insertAdjacentHTML`; DOM is built with `createEl` / `setText`.
- [x] No `console.log`; diagnostics go to the plugin's log (errors also to `console.error`).
- [x] No default hotkeys.
- [x] UI text is sentence case.
- [x] Every listener is registered for cleanup (`registerEvent`, `registerDomEvent`, `register`, `registerInterval`); views and render children clean up.
- [x] Settings stored with `loadData` / `saveData`; `onExternalSettingsChange` reloads them.
- [x] `FileSystemAdapter` checked before using the vault path; vault edits go through `vault.process` / the editor; deleting uses `fileManager.trashFile`.
- [x] No telemetry, no ads, no accounts, no obfuscated code.
- [x] Executables run with `spawn(exe, args, { shell: false })` only.
- [x] Network use disclosed in the README (GitHub, YouTube oEmbed/thumbnails, the sites yt-dlp contacts).
- [x] The hosts-file feature is disclosed in the README (what it changes, the admin prompt, backups).
- [x] `styles.css` uses Obsidian CSS variables and `ytdlp-` prefixed classes only.

## Submit

1. Fork `obsidianmd/obsidian-releases`.
2. Add to the end of `community-plugins.json`:

   ```json
   {
     "id": "ytdlpinterface",
     "name": "yt-dlp interface",
     "author": "Kfir Harel Gumai",
     "description": "Download video and audio from YouTube and many other sites with yt-dlp, right from your notes.",
     "repo": "kfirgumay2005-hash/ytdlpinterface"
   }
   ```

3. Open the pull request using the template, and tick its checklist.
4. Answer the review bot; fix anything it flags, release a new version, and comment on the PR.
