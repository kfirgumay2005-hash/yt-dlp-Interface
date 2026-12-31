import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { FileSystemAdapter, Plugin, debounce, normalizePath, type WorkspaceLeaf } from "obsidian";
import type { DownloadOptions, NetworkOptions, SubtitleOptions } from "./core/args.ts";
import { VIEW_TYPE_YTDLP } from "./core/constants.ts";
import { isSameOrInside, localFolder, portableFolder, resolveFolder, type HomeContext, type PluginFolderKey } from "./core/folders.ts";
import { log } from "./core/log.ts";
import { DEFAULT_SETTINGS, loadPersisted, type PersistedData, type PluginState, type SettingKey, type YtDlpSettings } from "./core/settings.ts";
import type { ToolId } from "./core/toolCandidates.ts";
import { markAllKnown, tutorialsToOffer } from "./core/tutorialProgress.ts";
import { registerCommands } from "./commands.ts";
import { NoteIntegration } from "./download/noteIntegration.ts";
import { gifPostProcessor, subtitlePostProcessor } from "./download/postprocess.ts";
import { registerNoteCommands } from "./noteCommands.ts";
import { registerMenus } from "./ui/menus.ts";
import { LibraryService } from "./download/libraryService.ts";
import { registerFillTitles } from "./fillTitlesCommand.ts";
import { HostsController } from "./hosts/hostsController.ts";
import { HostsService } from "./hosts/hostsService.ts";
import { registerHostsCommands, registerHostsUi } from "./hosts/hostsUi.ts";
import { registerPlayer } from "./player/render.ts";
import { SearchTab } from "./ui/view/searchTab.ts";
import { LibraryTab } from "./ui/view/libraryTab.ts";
import { registerSeriesMode } from "./ui/view/series.ts";
import { OptionsModal } from "./ui/optionsModal.ts";
import { ConvertService } from "./convert/convertService.ts";
import { registerConvertUi } from "./convert/convertUi.ts";
import { DownloadService } from "./download/service.ts";
import type { CategoryId } from "./settings/categories.ts";
import { YtDlpSettingTab } from "./settings/settingTab.ts";
import { DETECT_ORDER, ToolManager } from "./tools/toolManager.ts";
import { ToolService } from "./tools/toolService.ts";
import { TutorialEngine } from "./tutorial/engine.ts";
import { ALL_TUTORIALS } from "./tutorial/tutorials/index.ts";
import { LogModal } from "./ui/logModal.ts";
import { SetupModal } from "./ui/setupModal.ts";
import { DownloadStatus } from "./ui/statusBar.ts";
import { registerUpdateBanner } from "./ui/view/banners.ts";
import { defaultForm, DownloadTab, type PanelForm } from "./ui/view/downloadTab.ts";
import { ConvertTab } from "./ui/view/convertTab.ts";
import { LogTab } from "./ui/view/logTab.ts";
import { QueueTab } from "./ui/view/queueTab.ts";
import { registerTab, YtDlpView, type TabId } from "./ui/view/view.ts";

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

let tabsRegistered = false;
function registerCoreTabs(): void {
	if (tabsRegistered) return;
	tabsRegistered = true;
	registerTab("download", (p, v) => new DownloadTab(p, v));
	registerTab("search", (p) => new SearchTab(p));
	registerTab("convert", (p) => new ConvertTab(p));
	registerTab("queue", (p, v) => new QueueTab(p, v));
	registerTab("library", (p) => new LibraryTab(p));
	registerTab("log", (p) => new LogTab(p));
	registerUpdateBanner();
	registerSeriesMode();
	registerHostsUi();
}

export default class YtDlpPlugin extends Plugin {
	override settings: YtDlpSettings = structuredClone(DEFAULT_SETTINGS);
	state!: PluginState;
	tools!: ToolManager;
	toolService!: ToolService;
	downloads!: DownloadService;
	converter!: ConvertService;
	tutorials!: TutorialEngine;
	settingTab!: YtDlpSettingTab;
	status!: DownloadStatus;
	panelForm!: PanelForm;
	notes!: NoteIntegration;
	library!: LibraryService;
	/** The hosts-file manager (Windows only). */
	hosts: HostsController | null = null;
	private firstRunStarted = false;

	/** Absolute path of this plugin's folder. */
	get pluginDir(): string {
		return path.join(this.vaultBasePath(), this.manifest.dir ?? path.join(this.app.vault.configDir, "plugins", this.manifest.id));
	}

	/** Default location of each folder the plugin creates. */
	defaultFolder(key: PluginFolderKey): string {
		if (key === "toolsFolder") return path.join(this.pluginDir, "bin");
		if (key === "hostsBackupFolder") return path.join(this.pluginDir, "hosts-backups");
		return path.join(os.tmpdir(), "ytdlpinterface");
	}

	/** Absolute path of a plugin-created folder: the setting, or the default when it is empty. */
	folderPath(key: PluginFolderKey): string {
		return resolveFolder(this.settings[key], this.defaultFolder(key), { vaultBase: this.vaultBasePath(), ...this.homeContext() });
	}

	private homeContext(): HomeContext {
		return { homeDir: os.homedir(), p: path, exists: (f) => fs.existsSync(f) };
	}

	/** The folder on this computer for an outside-the-vault path that may come from another computer. */
	localPath(folder: string): string {
		return localFolder(folder, this.homeContext());
	}

	/** How to save a folder in the settings so it also works on computers with another user name. */
	portablePath(folder: string): string {
		return portableFolder(folder, os.homedir(), path);
	}

	override async onload(): Promise<void> {
		const loaded = loadPersisted(await this.loadData());
		this.settings = loaded.settings;
		this.state = loaded.state;
		log.debugEnabled = this.settings.debugLogging;
		log.info(`yt-dlp interface ${this.manifest.version} loaded`);

		this.tools = new ToolManager({
			getSettings: () => this.settings,
			getBinDir: () => this.folderPath("toolsFolder"),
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
		this.converter = new ConvertService(this);
		this.panelForm = defaultForm(this);
		this.notes = new NoteIntegration(this);
		this.library = new LibraryService(this);
		this.downloads.onDone.push((job) => this.library.record(job));
		this.downloads.onDone.push((job) => this.notes.afterDownload(job));
		this.downloads.engine.postProcessors.push(subtitlePostProcessor(this), gifPostProcessor(this));
		this.tutorials = new TutorialEngine(this, ALL_TUTORIALS);
		this.settingTab = new YtDlpSettingTab(this.app, this);
		this.addSettingTab(this.settingTab);

		registerCoreTabs();
		this.registerView(VIEW_TYPE_YTDLP, (leaf) => new YtDlpView(leaf, this));
		this.status = new DownloadStatus(this);
		this.status.mount();
		registerCommands(this);
		registerNoteCommands(this);
		registerMenus(this);
		registerFillTitles(this);
		registerConvertUi(this);
		if (HostsService.supported()) this.hosts = new HostsController(this);
		registerHostsCommands(this);
		registerPlayer(this);

		this.app.workspace.onLayoutReady(() => void this.afterLayoutReady());
	}

	override onunload(): void {
		this.downloads?.queue.shutdown();
		this.converter?.cancel();
		this.tutorials?.suspend();
	}

	/** The user just enabled the plugin: a good moment for the first-run setup. */
	override onUserEnable(): void {
		this.app.workspace.onLayoutReady(() => void this.runFirstRunIfNeeded());
	}

	/** data.json changed on disk (e.g. a sync service): reload settings (the queue stays as it is). */
	override async onExternalSettingsChange(): Promise<void> {
		const loaded = loadPersisted(await this.loadData());
		this.settings = loaded.settings;
		const queue = this.state.queue;
		this.state = { ...loaded.state, queue };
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
		void this.hosts?.init().catch((e) => log.error("Hosts manager failed to start", e));
		const detection = this.tools.detectAll().catch((e) => log.error("Tool detection failed", e));
		this.toolService.startBackgroundChecks();
		const st = this.state;
		const version = this.manifest.version;
		// Restored queued jobs start once tools are known.
		void detection.then(() => this.downloads.queue.pump());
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
		this.downloads?.queue.setPaused(true);
		try {
			return await new Promise((resolve) => {
				new SetupModal(this, { required, reason, onClose: ({ ready }) => resolve(ready) }).open();
			});
		} finally {
			this.downloads?.queue.setPaused(false);
		}
	}

	/** Open (or reveal) the side panel, optionally at a tab. */
	async openPanel(tab?: TabId): Promise<YtDlpView | null> {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(VIEW_TYPE_YTDLP)[0] ?? null;
		if (!leaf) {
			leaf = ws.getRightLeaf(false);
			if (!leaf) return null;
			await leaf.setViewState({ type: VIEW_TYPE_YTDLP, active: true });
		}
		await ws.revealLeaf(leaf);
		const view = leaf.view instanceof YtDlpView ? leaf.view : null;
		if (view && tab) view.show(tab);
		return view;
	}

	/** Re-render the open panel's current tab (after its state changed from outside). */
	refreshPanel(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_YTDLP)) {
			if (leaf.view instanceof YtDlpView) leaf.view.show(leaf.view.activeTab);
		}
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

	/** "Download with options…" for some links. */
	openOptions(urls: string[]): void {
		new OptionsModal(this, { urls }).open();
	}

	/** Vault path of an absolute path, or null when it is outside the vault. */
	vaultRelative(file: string): string | null {
		const base = this.vaultBasePath();
		return base && isSameOrInside(file, base, path) ? normalizePath(path.relative(base, file)) : null;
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

	/** Show the diagnostics log (the panel's Log tab). */
	showLog(): void {
		void this.openPanel("log").then((v) => {
			if (!v) new LogModal(this.app).open();
		});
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
		if (keys.some((k) => k === "ytDlpPath" || k === "ffmpegPath" || k === "denoPath" || k === "pythonPath" || k === "engine")) {
			await this.tools.detectAll();
		}
	}
}
