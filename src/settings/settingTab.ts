import { App, Notice, PluginSettingTab, Setting, setIcon, type SettingDefinitionItem } from "obsidian";
import { highlightSegments, searchSettings, type Range } from "../core/settingsSearch.ts";
import { resetKeys, type SettingKey } from "../core/settings.ts";
import { log } from "../core/log.ts";
import type YtDlpPlugin from "../main.ts";
import { confirm } from "../ui/confirmModal.ts";
import { CATEGORIES, CATEGORY_NAMES, CATEGORY_ORDER, categoryInfo, type CategoryId } from "./categories.ts";
import { ALL_SETTINGS } from "./definitions/index.ts";
import { buildSettingDefinitions, nativeSettings, updateNativeTab } from "./nativeSettings.ts";
import { visibleDefs, type SettingDef } from "./registry.ts";

function highlighted(text: string, ranges: readonly Range[]): DocumentFragment {
	const frag = createFragment();
	for (const seg of highlightSegments(text, ranges)) {
		if (seg.hit) frag.createEl("mark", { cls: "ytdlp-search-hit", text: seg.text });
		else frag.appendText(seg.text);
	}
	return frag;
}

export class YtDlpSettingTab extends PluginSettingTab {
	private plugin: YtDlpPlugin;
	private category: CategoryId = "tools";
	private query = "";
	private searchInput: HTMLInputElement | null = null;
	private navEl: HTMLElement | null = null;
	private bodyEl: HTMLElement | null = null;
	private cleanups: Array<() => void> = [];

	constructor(app: App, plugin: YtDlpPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	get currentCategory(): CategoryId {
		return this.category;
	}

	get isSearching(): boolean {
		return this.query.trim().length > 0;
	}

	/** Settings visible on this platform. */
	private defs(): SettingDef[] {
		return visibleDefs(ALL_SETTINGS, process.platform);
	}

	/** Categories that are visible on this platform and have at least one setting. */
	private categories(): CategoryId[] {
		const defs = this.defs();
		return CATEGORIES.filter((c) => (!c.platforms || c.platforms.includes(process.platform)) && defs.some((d) => d.category === c.id)).map(
			(c) => c.id,
		);
	}

	/**
	 * Obsidian 1.13+: the tab is drawn natively from these (one page per category) and every setting
	 * shows up in Obsidian's settings search. Older versions call display() instead.
	 */
	override getSettingDefinitions(): SettingDefinitionItem[] {
		if (!nativeSettings()) return [];
		return buildSettingDefinitions({
			plugin: this.plugin,
			categories: () => this.categories(),
			defsOf: (id) => this.defs().filter((d) => d.category === id),
			resetCategory: (id, keys) => this.resetCategory(id, keys),
			rerender: () => updateNativeTab(this),
		});
	}

	override display(): void {
		const { containerEl } = this;
		this.runCleanups();
		containerEl.empty();
		containerEl.addClass("ytdlp-settings");

		const top = containerEl.createDiv({ cls: "ytdlp-settings-top" });
		const searchWrap = top.createDiv({ cls: "ytdlp-settings-search-wrap" });
		const searchIcon = searchWrap.createSpan({ cls: "ytdlp-settings-search-icon" });
		setIcon(searchIcon, "search");
		this.searchInput = searchWrap.createEl("input", {
			cls: "ytdlp-settings-search",
			type: "search",
			attr: { placeholder: "Search all settings…", "aria-label": "Search all settings", spellcheck: "false" },
		});
		this.searchInput.value = this.query;
		this.searchInput.addEventListener("input", () => {
			this.query = this.searchInput?.value ?? "";
			this.renderBody();
		});
		this.searchInput.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && this.query) {
				e.preventDefault();
				e.stopPropagation();
				this.clearSearch();
			}
		});

		const layout = containerEl.createDiv({ cls: "ytdlp-settings-layout" });
		this.navEl = layout.createEl("nav", { cls: "ytdlp-settings-nav", attr: { "aria-label": "Settings categories" } });
		this.bodyEl = layout.createDiv({ cls: "ytdlp-settings-body" });

		const cats = this.categories();
		if (!cats.includes(this.category)) this.category = cats[0] ?? "tools";
		this.renderNav();
		this.renderBody();
	}

	override hide(): void {
		this.runCleanups();
		super.hide();
	}

	/** Show a category (used by commands and tutorials). Clears any search. */
	showCategory(id: CategoryId): void {
		this.category = id;
		this.query = "";
		if (this.searchInput) this.searchInput.value = "";
		this.renderNav();
		this.renderBody();
	}

	focusSearch(initial?: string): void {
		if (initial !== undefined) {
			this.query = initial;
			if (this.searchInput) this.searchInput.value = initial;
			this.renderBody();
		}
		this.searchInput?.focus();
		this.searchInput?.select();
	}

	clearSearch(): void {
		this.query = "";
		if (this.searchInput) this.searchInput.value = "";
		this.renderBody();
	}

	/** Re-render the current view (category or search results) keeping scroll position. */
	refresh(): void {
		const scroller = this.containerEl;
		const top = scroller.scrollTop;
		this.renderBody();
		scroller.scrollTop = top;
	}

	private runCleanups(): void {
		for (const fn of this.cleanups.splice(0)) {
			try {
				fn();
			} catch (e) {
				log.error("Settings cleanup failed", e);
			}
		}
	}

	private renderNav(): void {
		const nav = this.navEl;
		if (!nav) return;
		nav.empty();
		const searching = this.query.trim().length > 0;
		for (const id of this.categories()) {
			const info = categoryInfo(id);
			const item = nav.createEl("button", { cls: "ytdlp-settings-nav-item", attr: { type: "button" } });
			item.dataset.ytdlpCategoryNav = id;
			if (!searching && id === this.category) {
				item.addClass("is-active");
				item.setAttr("aria-current", "page");
			}
			setIcon(item.createSpan({ cls: "ytdlp-settings-nav-icon" }), info.icon);
			item.createSpan({ cls: "ytdlp-settings-nav-label", text: info.name });
			item.addEventListener("click", () => this.showCategory(id));
		}
	}

	private renderBody(): void {
		const body = this.bodyEl;
		if (!body) return;
		this.runCleanups();
		body.empty();
		const q = this.query.trim();
		this.containerEl.toggleClass("is-searching", q.length > 0);
		this.renderNav();
		if (q) this.renderSearch(body, q);
		else this.renderCategory(body, this.category);
	}

	private renderCategory(body: HTMLElement, id: CategoryId): void {
		const info = categoryInfo(id);
		const defs = this.defs().filter((d) => d.category === id);
		// Category title: a Setting heading (icon + name) with the reset button on the right.
		const header = new Setting(body).setHeading();
		header.settingEl.addClass("ytdlp-settings-category-header");
		header.settingEl.dataset.ytdlpCategory = id;
		header.nameEl.addClass("ytdlp-settings-category-title");
		setIcon(header.nameEl.createSpan({ cls: "ytdlp-settings-category-icon" }), info.icon);
		header.nameEl.createSpan({ text: info.name });

		const keys = defs.flatMap((d) => d.keys);
		if (keys.length > 0) {
			header.addButton((b) => {
				b.setButtonText("Reset this category").onClick(() => void this.resetCategory(id, keys));
				b.buttonEl.addClass("ytdlp-settings-reset-category");
			});
		}

		const list = body.createDiv({ cls: "ytdlp-settings-list" });
		for (const def of defs) this.renderDef(list, def, [], [], []);
	}

	private renderSearch(body: HTMLElement, q: string): void {
		const groups = searchSettings(this.defs(), q, CATEGORY_ORDER.filter((c) => this.categories().includes(c)), CATEGORY_NAMES);
		const results = body.createDiv({ cls: "ytdlp-settings-results" });
		if (groups.length === 0) {
			const empty = results.createDiv({ cls: "ytdlp-settings-empty" });
			empty.createDiv({ cls: "ytdlp-settings-empty-title", text: "No settings match" });
			empty.createDiv({
				cls: "ytdlp-settings-empty-hint",
				text: `Nothing matches “${q}”. Try a shorter or different word, like “path”, “update” or “log”.`,
			});
			return;
		}
		const count = groups.reduce((n, g) => n + g.matches.length, 0);
		results.createDiv({ cls: "ytdlp-settings-results-count", text: `${count} matching setting${count === 1 ? "" : "s"}` });
		for (const g of groups) {
			const info = categoryInfo(g.category as CategoryId);
			const head = results.createDiv({ cls: "ytdlp-settings-results-category" });
			setIcon(head.createSpan({ cls: "ytdlp-settings-category-icon" }), info.icon);
			const link = head.createEl("button", { cls: "ytdlp-link-button", text: info.name, attr: { type: "button" } });
			link.addEventListener("click", () => this.showCategory(info.id));
			const list = results.createDiv({ cls: "ytdlp-settings-list" });
			for (const m of g.matches) this.renderDef(list, m.setting, m.nameRanges, m.descRanges, m.matchedKeywords);
		}
	}

	private renderDef(parent: HTMLElement, def: SettingDef, nameRanges: Range[], descRanges: Range[], keywords: string[]): void {
		const wrap = parent.createDiv({ cls: "ytdlp-setting" });
		if (def.className) wrap.addClass(def.className);
		wrap.dataset.ytdlpSetting = def.id;
		const setting = new Setting(wrap).setName(highlighted(def.name, nameRanges)).setDesc(highlighted(def.desc, descRanges));
		if (keywords.length > 0 && nameRanges.length === 0 && descRanges.length === 0) {
			setting.descEl.createDiv({ cls: "ytdlp-search-keyword-hint", text: `Matches: ${keywords.join(", ")}` });
		}
		try {
			def.render({
				plugin: this.plugin,
				setting,
				containerEl: wrap,
				refresh: () => this.refresh(),
				onCleanup: (fn) => this.cleanups.push(fn),
			});
		} catch (e) {
			log.error(`Couldn't show setting ${def.id}`, e);
			wrap.createDiv({ cls: "ytdlp-tool-warning", text: "This setting couldn't be shown. See the log for details." });
		}
	}

	private async resetCategory(id: CategoryId, keys: SettingKey[]): Promise<void> {
		const ok = await confirm(this.app, {
			title: `Reset ${categoryInfo(id).name} settings?`,
			message: "Every setting in this category goes back to its default value.",
			confirmText: "Reset",
			destructive: true,
		});
		if (!ok) return;
		this.plugin.settings = resetKeys(this.plugin.settings, keys);
		await this.plugin.saveSettings();
		await this.plugin.onSettingsReset(keys);
		new Notice(`${categoryInfo(id).name} settings reset.`);
		if (nativeSettings()) updateNativeTab(this);
		else this.refresh();
	}
}
