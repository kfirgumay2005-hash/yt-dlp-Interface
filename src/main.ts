import * as path from "node:path";
import { FileSystemAdapter, Notice, Plugin, debounce } from "obsidian";
import { log } from "./core/log.ts";
import { DEFAULT_SETTINGS, loadPersisted, type PersistedData, type PluginState, type SettingKey, type YtDlpSettings } from "./core/settings.ts";
import { markAllKnown, tutorialsToOffer } from "./core/tutorialProgress.ts";
import type { CategoryId } from "./settings/categories.ts";
import { YtDlpSettingTab } from "./settings/settingTab.ts";
import { DETECT_ORDER, ToolManager } from "./tools/toolManager.ts";
import { ToolService } from "./tools/toolService.ts";
import type { ToolId } from "./core/toolCandidates.ts";
import { TutorialEngine } from "./tutorial/engine.ts";
import { ALL_TUTORIALS } from "./tutorial/tutorials/index.ts";
import { SetupModal } from "./ui/setupModal.ts";
import { DownloadService } from "./download/service.ts";
import type { DownloadOptions, NetworkOptions, SubtitleOptions } from "./core/args.ts";
import { extractUrls } from "./core/urls.ts";
import { LogModal } from "./ui/logModal.ts";
import { TutorialPicker } from "./ui/tutorialPicker.ts";

/** Obsidian's settings modal; not part of the public typings. */
interface AppSettingModal {
	open(): void;
	openTabById(id: string): void;
	activeTab?: unknown;
	containerEl?: HTMLElement;
}

export interface OpenSettingsOptions {
	category?: CategoryId;
	/** Focus the search box; a string also fills it in. */
	search?: boolean | string;
}

export default class YtDlpPlugin extends Plugin {
	override settings: YtDlpSettings = structuredClone(DEFAULT_SETTINGS);
	state!: PluginState;
	tools!: ToolManager;
	toolService!: ToolService;
	downloads!: DownloadService;
	tutorials!: TutorialEngine;
	settingTab!: YtDlpSettingTab;
	private firstRunStarted = false;

	/** Absolute path of this plugin's folder. */
	get pluginDir(): string {
		const adapter = this.app.vault.adapter;
		const base = adapter instanceof FileSystemAdapter ? adapter.getBasePath() : "";
		return path.join(base, this.manifest.dir ?? path.join(this.app.vault.configDir, "plugins", this.manifest.id));
	}

	override async onload(): Promise<void> {
		const loaded = loadPersisted(await this.loadData());
		this.settings = loaded.settings;
		this.state = loaded.state;
		log.debugEnabled = this.settings.debugLogging;
		log.info(`yt-dlp plugin ${this.manifest.version} loaded`);

		this.tools = new ToolManager({
			getSettings: () => this.settings,
			binDir: path.join(this.pluginDir, "bin"),
			getPythonMin: () => this.state.pythonMin,
		});
		for (const id of DETECT_ORDER) {
			const cached = this.state.tools[id];
			if (cached) this.tools.seed(id, cached);
		}
		const saveToolCache = debounce(() => void this.savePersisted(), 2000, true);
		this.register(
			this.tools.subscribe((id, st) => {
				if (st.checking) return;
				this.state.tools[id] = { found: st.found, path: st.path, version: st.version, source: st.source, checkedAt: st.checkedAt ?? Date.now() };
				saveToolCache();
			}),
		);

		this.toolService = new ToolService(this);
		this.downloads = new DownloadService(this);
		this.tutorials = new TutorialEngine(this, ALL_TUTORIALS);
		this.settingTab = new YtDlpSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
		this.registerCommands();

		this.app.workspace.onLayoutReady(() => void this.afterLayoutReady());
	}

	override onunload(): void {
		this.downloads?.queue.shutdown();
		this.tutorials?.suspend();
	}

	/** The user just enabled the plugin: a good moment for the first-run setup. */
	override onUserEnable(): void {
		this.app.workspace.onLayoutReady(() => void this.runFirstRunIfNeeded());
	}

	/** data.json changed on disk (e.g. a sync service): reload settings. */
	override async onExternalSettingsChange(): Promise<void> {
		const loaded = loadPersisted(await this.loadData());
		this.settings = loaded.settings;
		this.state = loaded.state;
		log.debugEnabled = this.settings.debugLogging;
		log.info("Settings reloaded after an external change");
		await this.tools.detectAll();
	}

	private async runFirstRunIfNeeded(): Promise<boolean> {
		const st = this.state;
		if (st.firstRunDone || this.firstRunStarted) return false;
		this.firstRunStarted = true;
		st.firstRunDone = true;
		st.lastVersion = this.manifest.version;
		st.tutorials = markAllKnown(st.tutorials, ALL_TUTORIALS);
		await this.savePersisted();
		this.openSetup({ firstRun: true });
		return true;
	}

	private async afterLayoutReady(): Promise<void> {
		void this.toolService.installer.cleanup();
		const detection = this.tools.detectAll().catch((e) => log.error("Tool detection failed", e));
		this.toolService.startBackgroundChecks();
		const st = this.state;
		const version = this.manifest.version;
		if (await this.runFirstRunIfNeeded()) {
			await detection;
			return;
		}
		if (st.lastVersion !== version) {
			st.lastVersion = version;
			await this.savePersisted();
			if (this.settings.showNewFeatureTutorials) this.tutorials.offer(tutorialsToOffer(st.tutorials, this.tutorials.available()));
		}
		if (st.tutorials.resume) this.tutorials.offerResume();
		await detection;
	}

	openSetup(opts: { firstRun?: boolean } = {}): void {
		new SetupModal(this, {
			firstRun: opts.firstRun,
			onClose: ({ takeTour }) => {
				if (takeTour) void this.tutorials.start("welcome");
			},
		}).open();
	}

	/**
	 * Make sure the tools an action needs are there. If not, open the setup dialog and resolve
	 * when it closes: true when everything needed is now available.
	 */
	async ensureTools(required: ToolId[], reason: string): Promise<boolean> {
		const missing = () => required.filter((id) => !this.tools.get(id).found);
		if (missing().length > 0) await this.tools.detectAll();
		if (missing().length === 0) return true;
		return new Promise((resolve) => {
			new SetupModal(this, {
				required,
				reason,
				onClose: ({ ready }) => resolve(ready),
			}).open();
		});
	}

	private registerCommands(): void {
		this.addCommand({
			id: "search-settings",
			name: "Search settings…",
			callback: () => void this.openSettings({ search: true }),
		});
		this.addCommand({
			id: "start-tutorial",
			name: "Start tutorial…",
			callback: () => new TutorialPicker(this).open(),
		});
		this.addCommand({
			id: "open-tools-setup",
			name: "Open tools setup",
			callback: () => this.openSetup(),
		});
		this.addCommand({
			id: "download-clipboard",
			name: "Download link from clipboard",
			callback: async () => {
				const urls = extractUrls(await navigator.clipboard.readText());
				if (urls.length === 0) {
					new Notice("No link found in the clipboard.");
					return;
				}
				await this.downloads.startDownloads(urls.map((url) => ({ url })));
			},
		});
		this.addCommand({
			id: "check-tool-updates",
			name: "Check for tool updates",
			callback: () => void this.toolService.checkAndReport(),
		});
		this.addCommand({
			id: "update-yt-dlp",
			name: "Update yt-dlp now",
			callback: async () => {
				await this.toolService.checkForUpdates(true);
				const st = this.tools.get("yt-dlp");
				if (!st.found) {
					await this.toolService.install(["yt-dlp"]);
					return;
				}
				if (!this.toolService.updateAvailable("yt-dlp")) {
					new Notice(`yt-dlp ${st.version} is the latest version on the ${this.settings.ytDlpChannel} channel.`);
					return;
				}
				await this.toolService.update("yt-dlp");
			},
		});
		this.addCommand({
			id: "check-tools",
			name: "Check tools again",
			callback: async () => {
				await this.tools.detectAll();
				const missing = this.tools.all().filter((s) => !s.found && s.id !== "python");
				new Notice(missing.length === 0 ? "All tools found." : `Missing: ${missing.map((s) => s.id).join(", ")}`);
			},
		});
	}

	/** Open the plugin's settings tab, optionally at a category or with the search focused. */
	async openSettings(opts: OpenSettingsOptions = {}): Promise<void> {
		const modal = (this.app as unknown as { setting?: AppSettingModal }).setting;
		if (!modal) return;
		const showing = modal.activeTab === this.settingTab && !!this.settingTab.containerEl.isConnected;
		if (!showing) {
			modal.open();
			modal.openTabById(this.manifest.id);
		}
		if (opts.category && (this.settingTab.currentCategory !== opts.category || this.settingTab.isSearching)) {
			this.settingTab.showCategory(opts.category);
		}
		if (opts.search !== undefined && opts.search !== false) {
			// Let the tab finish rendering before focusing.
			window.setTimeout(() => this.settingTab.focusSearch(typeof opts.search === "string" ? opts.search : undefined), 50);
		}
	}

	/** Absolute path of the vault folder on disk. */
	vaultBasePath(): string {
		const a = this.app.vault.adapter;
		return a instanceof FileSystemAdapter ? a.getBasePath() : "";
	}

	downloadOptions(): DownloadOptions {
		const s = this.settings;
		return {
			outputTemplate: s.outputTemplate,
			embedMetadata: s.embedMetadata,
			embedThumbnail: s.embedThumbnail,
			embedChapters: s.embedChapters,
			maxHeight: s.maxHeight,
			container: s.container,
			keepUploadDate: s.keepUploadDate,
		};
	}

	networkOptions(): NetworkOptions {
		const s = this.settings;
		return {
			proxy: s.proxy,
			rateLimit: s.rateLimit,
			retries: s.retries,
			cookiesMode: s.cookiesMode,
			cookiesBrowser: s.cookiesBrowser,
			cookiesProfile: s.cookiesProfile,
			cookiesFile: s.cookiesFile,
			corporateNetwork: s.corporateNetwork,
			extraArgs: s.extraArgs,
		};
	}

	subtitleOptions(): SubtitleOptions {
		const s = this.settings;
		return { enabled: s.subtitlesEnabled, auto: s.subtitlesAuto, langs: s.subtitleLangs };
	}

	/** Show the diagnostics log. */
	showLog(): void {
		new LogModal(this.app).open();
	}

	private persisted(): PersistedData {
		return { schema: 1, settings: this.settings, state: this.state };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.persisted());
	}

	async savePersisted(): Promise<void> {
		await this.saveData(this.persisted());
	}

	/** Apply side effects of settings that were reset to defaults. */
	async onSettingsReset(keys: readonly SettingKey[]): Promise<void> {
		if (keys.includes("debugLogging")) log.debugEnabled = this.settings.debugLogging;
		if (keys.some((k) => k === "ytDlpPath" || k === "ffmpegPath" || k === "denoPath" || k === "pythonPath")) {
			await this.tools.detectAll();
		}
	}
}
