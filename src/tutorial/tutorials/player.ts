import type { TutorialDef } from "../types.ts";

export const playerTutorial: TutorialDef = {
	id: "player",
	title: "In-note player & offline copies",
	version: 1,
	description: "Watch YouTube links right in your notes with a native player, and keep offline copies that play without internet.",
	steps: [
		{
			title: "Turn the player on",
			body: "With this on, a YouTube link on its own line — or an embed like ![caption](link) — becomes a player in Reading view and Live Preview. It's off by default.",
			prepare: (p) => p.openSettings({ category: "interface" }),
			target: '[data-ytdlp-setting="renderPlayer"]',
		},
		{
			title: "Watching",
			body: "Press play: the plugin asks yt-dlp for the streams (a second or two). Times in the link (t=, start=, end=) are respected.",
		},
		{
			title: "Controls and shortcuts",
			body: "Seek bar with buffered part, volume (remembered), speed, quality (keeps your position), picture-in-picture and fullscreen. Click the player, then: Space/K play-pause, J/L ±10 s, ←/→ ±5 s, ↑/↓ volume, M mute, F fullscreen, P picture-in-picture, 0–9 jump to 0–90%.",
		},
		{
			title: "Player quality",
			body: "The quality the player starts with.",
			prepare: (p) => p.openSettings({ category: "interface" }),
			target: '[data-ytdlp-setting="playerQuality"]',
		},
		{
			title: "Save offline",
			body: "“Save offline” (on the player, and in the Search tab) downloads the video and the audio as two files — no ffmpeg needed — and replaces the link with an offline player that plays both in sync, even without internet.",
			prepare: (p) => p.openSettings({ category: "interface" }),
			target: '[data-ytdlp-setting="offlineQuality"]',
		},
		{
			title: "The offline block",
			body: "The offline player is a small ```yt-dlp-offline``` block in your note with the title, the two files and the source link. Edit it like any text; move the files and update the paths if needed.",
		},
		{
			title: "Blocked YouTube",
			body: "If YouTube is blocked in your hosts file, the player says so and offers to unblock it.",
		},
	],
};
