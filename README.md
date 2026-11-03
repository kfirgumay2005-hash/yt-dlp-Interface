# yt-dlp for Obsidian

Download video and audio from YouTube and many other sites with [yt-dlp](https://github.com/yt-dlp/yt-dlp), right from your notes.

> **Status:** early development (milestone 1 of 10). Tool detection, the settings system with search, and the tutorial engine are in place. Downloading arrives in later milestones.

## What works now

- **Tool detection**: finds yt-dlp, ffmpeg (+ ffprobe), deno and Python. It looks in your own path from settings, the plugin's `bin/` folder, common install locations (WinGet, scoop, chocolatey, Homebrew, `~/.deno/bin`, …) and `PATH`, including the Windows registry PATH when Obsidian was started before a tool was installed. Shows the version and where each tool was found.
- **Use your own `yt-dlp.exe`**: point to it in *Settings → yt-dlp → Tools*, with *Browse…* and *Test*.
- **Settings with categories and search**: a search box at the top filters every setting across all categories.
- **Interactive tutorials**: guided tours that highlight the real buttons and settings.

## Commands

- *Search settings…*
- *Start tutorial…*
- *Open tools setup*
- *Check tools again*

No default hotkeys; assign your own in Obsidian's Hotkeys settings.

## Privacy and network use

- No telemetry, accounts or ads.
- In this version the plugin makes no network requests. It runs the tools on your computer to read their versions (`yt-dlp --version`, `ffmpeg -version`, `deno --version`, `python --version`), and on Windows it runs `reg query` to read your PATH.
- Later versions will contact GitHub to download and update yt-dlp, ffmpeg and deno, and yt-dlp itself will contact the sites you download from. This section will list every one of those.

## Development

```
npm install
npm run dev     # watch build into main.js
npm run build   # typecheck + production build
npm test        # unit tests (Node's built-in test runner)
```

## License

MIT © Kfir Harel Gumai
