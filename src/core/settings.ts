/**
 * The settings model, its defaults and the persisted data shape. Pure.
 * Every field here must be registered in src/settings/definitions/ (rule 5 in CLAUDE.md).
 */

import { DEFAULT_INSERT_TEMPLATE, DEFAULT_NOTE_TEMPLATE, DEFAULT_REPLACE_TEMPLATE } from "./templates.ts";
import { DEFAULT_VIDEO_SITES } from "./urls.ts";
import { restoreJobs, type DownloadJob } from "./jobs.ts";
import { YOUTUBE_HOSTS } from "./hosts.ts";
import { restoreLibrary, type LibraryItem } from "./library.ts";
import { BUILTIN_PRESETS, DEFAULT_PRESET_ID, reconcilePresets, type Container, type Preset } from "./presets.ts";

export interface FavoriteFolder {
	name: string;
	/** Vault-relative folder ("" = root), or an absolute path outside the vault. */
	folder: string;
}

export interface HostGroup {
	name: string;
	hosts: string[];
}

export type DestinationMode = "attachments" | "custom" | "favorite" | "ask";

export interface YtDlpSettings {
	// Tools
	ytDlpPath: string;
	ffmpegPath: string;
	denoPath: string;
	pythonPath: string;
	/** "binary": standalone yt-dlp executable. "pip": `python -m yt_dlp`. */
	engine: "binary" | "pip";

	// Updates
	ytDlpChannel: "stable" | "nightly" | "master";
	updateCheckIntervalHours: number;
	autoUpdateYtDlp: boolean;
	autoUpdateFfmpeg: boolean;
	autoUpdateDeno: boolean;
	notifyBeforeDownload: boolean;

	// Downloads
	defaultPresetId: string;
	maxHeight: number;
	container: Container;
	embedMetadata: boolean;
	embedThumbnail: boolean;
	embedChapters: boolean;
	outputTemplate: string;
	overwrite: "rename" | "ask";
	concurrency: number;
	keepUploadDate: boolean;

	// Presets
	presets: Preset[];
	deletedBuiltinPresets: string[];

	// Subtitles
	subtitlesEnabled: boolean;
	subtitlesAuto: boolean;
	subtitleLangs: string;
	subtitlesCleanup: boolean;
	embedSubtitles: boolean;
	keepSrt: boolean;

	// Folders
	destinationMode: DestinationMode;
	customFolder: string;
	favorites: FavoriteFolder[];
	seriesFolder: string;
	episodePadding: number;
	seriesIncludeTitle: boolean;
	/** Plugin-created folders; empty = default (see core/folders.ts). */
	toolsFolder: string;
	hostsBackupFolder: string;
	tempFolder: string;

	// Search
	searchResults: number;

	// Network
	proxy: string;
	rateLimit: string;
	retries: number;
	cookiesMode: "off" | "browser" | "file";
	cookiesBrowser: string;
	cookiesProfile: string;
	cookiesFile: string;
	corporateNetwork: boolean;
	extraArgs: string;

	// Note integration
	insertIntoNote: boolean;
	insertTemplate: string;
	replaceTemplate: string;
	createNotePerDownload: boolean;
	noteTemplate: string;
	noteFolder: string;

	// Interface
	quietDoneNotices: boolean;
	showRibbon: boolean;
	showStatusBar: boolean;
	contextMenuScope: "all" | "video-sites";
	videoSites: string;
	renderPlayer: boolean;
	playerQuality: number;
	playerVolume: number;
	playerMuted: boolean;
	offlineQuality: number;

	// Hosts file (Windows)
	hostGroups: HostGroup[];
	hostsDefaultIp: string;
	hostsBackupsKeep: number;
	hostsTempUnblock: "ask" | "temporary" | "never";
	/** Adding "example.com" also adds "www.example.com". */
	hostsAddWww: boolean;
	/** Erase hosts.ics at startup and after every block/unblock when it has content. */
	hostsAutoClearIcs: boolean;

	// Tutorials
	showNewFeatureTutorials: boolean;

	// Advanced
	debugLogging: boolean;
}

export const DEFAULT_SETTINGS: YtDlpSettings = {
	ytDlpPath: "",
	ffmpegPath: "",
	denoPath: "",
	pythonPath: "",
	engine: "binary",

	ytDlpChannel: "stable",
	updateCheckIntervalHours: 24,
	autoUpdateYtDlp: false,
	autoUpdateFfmpeg: false,
	autoUpdateDeno: false,
	notifyBeforeDownload: true,

	defaultPresetId: DEFAULT_PRESET_ID,
	maxHeight: 0,
	container: "",
	embedMetadata: true,
	embedThumbnail: true,
	embedChapters: true,
	outputTemplate: "%(title)s.%(ext)s",
	overwrite: "rename",
	concurrency: 2,
	keepUploadDate: false,

	presets: structuredClone(BUILTIN_PRESETS),
	deletedBuiltinPresets: [],

	subtitlesEnabled: false,
	subtitlesAuto: true,
	subtitleLangs: "en",
	subtitlesCleanup: true,
	embedSubtitles: true,
	keepSrt: false,

	destinationMode: "attachments",
	customFolder: "Media",
	favorites: [],
	seriesFolder: "Series",
	episodePadding: 5,
	seriesIncludeTitle: false,
	toolsFolder: "",
	hostsBackupFolder: "",
	tempFolder: "",

	searchResults: 20,

	proxy: "",
	rateLimit: "",
	retries: 10,
	cookiesMode: "off",
	cookiesBrowser: "chrome",
	cookiesProfile: "",
	cookiesFile: "",
	corporateNetwork: typeof process !== "undefined" && process.platform === "win32",
	extraArgs: "",

	insertIntoNote: false,
	insertTemplate: DEFAULT_INSERT_TEMPLATE,
	replaceTemplate: DEFAULT_REPLACE_TEMPLATE,
	createNotePerDownload: false,
	noteTemplate: DEFAULT_NOTE_TEMPLATE,
	noteFolder: "Media notes",

	quietDoneNotices: false,
	showRibbon: true,
	showStatusBar: true,
	contextMenuScope: "video-sites",
	renderPlayer: false,
	playerQuality: 720,
	playerVolume: 0.8,
	playerMuted: false,
	offlineQuality: 720,
	videoSites: DEFAULT_VIDEO_SITES.join("\n"),

	hostGroups: [{ name: "YouTube", hosts: [...YOUTUBE_HOSTS] }],
	hostsDefaultIp: "127.0.0.1",
	hostsBackupsKeep: 20,
	hostsTempUnblock: "ask",
	hostsAddWww: true,
	hostsAutoClearIcs: false,

	showNewFeatureTutorials: true,

	debugLogging: false,
};

export type SettingKey = keyof YtDlpSettings;

/** Allowed values of string-union settings; anything else falls back to the default. */
export const ENUM_SETTINGS: Partial<Record<SettingKey, readonly string[]>> = {
	engine: ["binary", "pip"],
	ytDlpChannel: ["stable", "nightly", "master"],
	container: ["", "mp4", "mkv", "webm", "mov"],
	overwrite: ["rename", "ask"],
	destinationMode: ["attachments", "custom", "favorite", "ask"],
	cookiesMode: ["off", "browser", "file"],
	contextMenuScope: ["all", "video-sites"],
	hostsTempUnblock: ["ask", "temporary", "never"],
	cookiesBrowser: ["brave", "chrome", "chromium", "edge", "firefox", "opera", "safari", "vivaldi", "whale"],
};

/** Numeric settings with their allowed range. */
export const NUMBER_RANGES: Partial<Record<SettingKey, { min: number; max: number }>> = {
	updateCheckIntervalHours: { min: 1, max: 24 * 30 },
	maxHeight: { min: 0, max: 4320 },
	concurrency: { min: 1, max: 8 },
	retries: { min: 0, max: 100 },
	episodePadding: { min: 1, max: 6 },
	searchResults: { min: 5, max: 50 },
	hostsBackupsKeep: { min: 1, max: 200 },
	playerQuality: { min: 144, max: 4320 },
	offlineQuality: { min: 144, max: 4320 },
};

export function sanitizeSettings(s: YtDlpSettings): YtDlpSettings {
	const out = { ...s } as Record<string, unknown>;
	const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
	for (const [k, allowed] of Object.entries(ENUM_SETTINGS)) {
		if (!allowed.includes(out[k] as string)) out[k] = defaults[k];
	}
	for (const [k, r] of Object.entries(NUMBER_RANGES)) {
		const v = out[k];
		if (typeof v !== "number" || !Number.isFinite(v)) out[k] = defaults[k];
		else out[k] = Math.min(r.max, Math.max(r.min, Math.round(v)));
	}
	const vol = Number(out.playerVolume);
	out.playerVolume = Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : defaults.playerVolume;
	const deleted = Array.isArray(out.deletedBuiltinPresets) ? (out.deletedBuiltinPresets as unknown[]).filter((x): x is string => typeof x === "string") : [];
	out.deletedBuiltinPresets = deleted;
	out.presets = reconcilePresets(out.presets, deleted);
	if (!(out.presets as Preset[]).some((p) => p.id === out.defaultPresetId)) out.defaultPresetId = (out.presets as Preset[])[0]?.id ?? DEFAULT_PRESET_ID;
	out.hostGroups = (Array.isArray(out.hostGroups) ? (out.hostGroups as unknown[]) : [])
		.filter((g): g is HostGroup => !!g && typeof (g as HostGroup).name === "string" && Array.isArray((g as HostGroup).hosts))
		.map((g) => ({ name: g.name, hosts: g.hosts.filter((h) => typeof h === "string") }));
	out.favorites = (Array.isArray(out.favorites) ? (out.favorites as unknown[]) : [])
		.filter((f): f is FavoriteFolder => !!f && typeof (f as FavoriteFolder).folder === "string")
		.map((f) => ({ name: typeof f.name === "string" ? f.name : "", folder: f.folder }))
		.slice(0, 3);
	return out as unknown as YtDlpSettings;
}

export function findPreset(s: YtDlpSettings, id: string): Preset | undefined {
	return s.presets.find((p) => p.id === id);
}

/** Cached result of the last detection of one tool. */
export interface ToolStatusCache {
	found: boolean;
	path?: string;
	version?: string;
	source?: string;
	checkedAt: number;
}

export interface TutorialProgressState {
	/** Tutorials completed, with the tutorial version that was completed. */
	completed: Record<string, number>;
	/** Tutorials the user has been offered or that existed at install time, with the version known. */
	known: Record<string, number>;
	/** A tutorial interrupted part-way (e.g. by a reload). */
	resume?: { id: string; step: number };
}

/** A tool installed into bin/ by the plugin. */
export interface InstallRecord {
	version: string;
	tag: string;
	assetName: string;
	/** Asset timestamp; used for ffmpeg, whose builds share one "latest" tag. */
	assetUpdatedAt: string;
	installedAt: number;
	channel?: string;
}

/** The newest release seen on GitHub for a tool. */
export interface LatestRelease {
	tag: string;
	version: string;
	publishedAt: string;
	assetUpdatedAt?: string;
	htmlUrl: string;
	notes: string;
	channel?: string;
	checkedAt: number;
}

export interface PluginState {
	/** True once the first-run flow (setup + welcome tutorial offer) has been shown. */
	firstRunDone: boolean;
	/** Plugin version that last ran, to detect updates. */
	lastVersion: string;
	tutorials: TutorialProgressState;
	tools: Partial<Record<string, ToolStatusCache>>;
	installs: Partial<Record<string, InstallRecord>>;
	latest: Partial<Record<string, LatestRelease>>;
	lastUpdateCheck: number;
	/** GitHub rate limit: don't call the API again before this time (epoch ms). */
	rateLimitedUntil: number;
	/** "Skip this version" per tool. */
	skippedVersions: Record<string, string>;
	/** Minimum Python version read from the latest yt-dlp release notes. */
	pythonMin: string;
	/** The download queue (running jobs become "interrupted" after a reload). */
	queue: DownloadJob[];
	/** Hosts temporarily unblocked for downloads, to block again when those jobs finish. */
	pendingReblock: { hosts: string[]; jobIds: string[] } | null;
	/** Every file the plugin downloaded (pruned when files disappear). */
	library: LibraryItem[];
	/** Last tab shown in the side panel. */
	lastTab: "download" | "search" | "convert" | "queue" | "library" | "hosts" | "log";
	/** True once music.youtube.com was taken out of a YouTube group saved by an older version. */
	youtubeMusicMigrated: boolean;
}

export interface PersistedData {
	schema: 1;
	settings: YtDlpSettings;
	state: PluginState;
}

export const DEFAULT_STATE: PluginState = {
	firstRunDone: false,
	lastVersion: "",
	tutorials: { completed: {}, known: {} },
	tools: {},
	installs: {},
	latest: {},
	lastUpdateCheck: 0,
	rateLimitedUntil: 0,
	skippedVersions: {},
	pythonMin: "",
	queue: [],
	pendingReblock: null,
	library: [],
	lastTab: "download",
	youtubeMusicMigrated: false,
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Overlay `saved` on top of `defaults`: unknown keys are dropped, and a saved value is only
 * accepted when its type matches the default's type (so a corrupt data.json can't break the plugin).
 * Nested plain objects are merged recursively; arrays are taken as a whole.
 */
export function mergeWithDefaults<T extends object>(defaults: T, saved: unknown): T {
	const out = structuredClone(defaults) as Record<string, unknown>;
	if (!isPlainObject(saved)) return out as T;
	for (const key of Object.keys(out)) {
		if (!(key in saved)) continue;
		const d = out[key];
		const s = saved[key];
		if (isPlainObject(d)) {
			// Record-like defaults ({}) accept any saved object as-is.
			if (Object.keys(d).length === 0) {
				if (isPlainObject(s)) out[key] = structuredClone(s);
			} else {
				out[key] = mergeWithDefaults(d, s);
			}
		} else if (Array.isArray(d)) {
			if (Array.isArray(s)) out[key] = structuredClone(s);
		} else if (d === undefined || d === null || typeof d === typeof s) {
			out[key] = s;
		}
	}
	return out as T;
}

export function loadPersisted(raw: unknown): PersistedData {
	const obj = isPlainObject(raw) ? raw : {};
	const state = mergeWithDefaults(DEFAULT_STATE, obj.state);
	// Optional fields aren't in the defaults; carry them over when well-formed.
	const savedTut = isPlainObject(obj.state) && isPlainObject(obj.state.tutorials) ? obj.state.tutorials : undefined;
	const resume = savedTut?.resume;
	if (isPlainObject(resume) && typeof resume.id === "string" && typeof resume.step === "number") {
		state.tutorials.resume = { id: resume.id, step: resume.step };
	}
	state.queue = restoreJobs(isPlainObject(obj.state) ? obj.state.queue : []);
	state.library = restoreLibrary(isPlainObject(obj.state) ? obj.state.library : []);
	const pr = isPlainObject(obj.state) ? obj.state.pendingReblock : null;
	state.pendingReblock =
		isPlainObject(pr) && Array.isArray(pr.hosts) && Array.isArray(pr.jobIds)
			? { hosts: pr.hosts.filter((h): h is string => typeof h === "string"), jobIds: pr.jobIds.filter((h): h is string => typeof h === "string") }
			: null;
	const settings = sanitizeSettings(mergeWithDefaults(DEFAULT_SETTINGS, obj.settings));
	if (!state.youtubeMusicMigrated) {
		settings.hostGroups = withoutYouTubeMusic(settings.hostGroups);
		state.youtubeMusicMigrated = true;
	}
	return { schema: 1, settings, state };
}

/** Older versions put music.youtube.com in the YouTube group; YouTube Music is no longer blocked by default. */
export function withoutYouTubeMusic(groups: HostGroup[]): HostGroup[] {
	return groups.map((g) => (g.name.toLowerCase() === "youtube" ? { ...g, hosts: g.hosts.filter((h) => h !== "music.youtube.com") } : g));
}

/** Return a copy of `settings` with `keys` reset to their defaults. */
export function resetKeys(settings: YtDlpSettings, keys: readonly SettingKey[]): YtDlpSettings {
	const out = { ...settings } as Record<string, unknown>;
	for (const k of keys) out[k] = structuredClone(DEFAULT_SETTINGS[k]);
	return out as unknown as YtDlpSettings;
}

/** Settings export: a JSON document with a marker so imports can be validated. */
export function exportSettingsJson(settings: YtDlpSettings, pluginVersion: string): string {
	return JSON.stringify({ kind: "ytdlpinterface-settings", pluginVersion, settings }, null, 2);
}

export interface ImportResult {
	settings: YtDlpSettings;
	/** Keys present in the file that are unknown or had the wrong type and were ignored. */
	ignored: string[];
}

export function importSettingsJson(json: string): ImportResult {
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new Error("The file is not valid JSON.");
	}
	if (!isPlainObject(parsed) || parsed.kind !== "ytdlpinterface-settings" || !isPlainObject(parsed.settings)) {
		throw new Error("This is not a yt-dlp interface settings export.");
	}
	const saved = parsed.settings;
	const settings = sanitizeSettings(mergeWithDefaults(DEFAULT_SETTINGS, saved));
	const ignored = Object.keys(saved).filter((k) => {
		if (!(k in DEFAULT_SETTINGS)) return true;
		const d = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[k];
		return Array.isArray(d) ? !Array.isArray(saved[k]) : typeof d !== typeof saved[k];
	});
	return { settings, ignored };
}
