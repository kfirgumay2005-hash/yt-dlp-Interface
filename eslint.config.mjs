// Obsidian's review rules (the same ones the community-plugin scan uses). Run with `npm run lint`.
import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
	{ ignores: ["main.js", "node_modules/**", "bin/**", "tests/**", "*.mjs", "*.cjs"] },
	...obsidianmd.configs.recommended,
	{
		files: ["src/**/*.ts"],
		languageOptions: {
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
			},
		},
		rules: {
			// Names of programs and of Obsidian UI keep their own casing.
			"obsidianmd/ui/sentence-case": [
				"warn",
				{
					brands: ["yt-dlp", "yt-dlp interface", "Python", "YouTube", "GIF", "ffmpeg", "deno"],
					ignoreWords: ["cursor", "Cursor"],
					// Command-line examples (-S, -f values) and messages quoting setting or command names.
					ignoreRegex: ["\\(-S\\)", "\\bbv\\*", "vcodec:", "\\b192K\\b", "python -m", "→", "“"],
				},
			],
		},
	},
]);
