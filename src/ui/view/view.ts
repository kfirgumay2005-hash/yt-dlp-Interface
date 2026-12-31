/**
 * The "yt-dlp interface" side panel: a tab bar (Download, Search, Convert, Queue, Library, Hosts, Log) and the
 * active tab's content. Tabs are small classes that render into the panel and clean up after.
 */

import { ItemView, setIcon, type WorkspaceLeaf } from "obsidian";
import { VIEW_TYPE_YTDLP } from "../../core/constants.ts";
import type YtDlpPlugin from "../../main.ts";

export type TabId = "download" | "search" | "convert" | "queue" | "library" | "hosts" | "log";

export interface PanelTab {
	readonly id: TabId;
	readonly title: string;
	readonly icon: string;
	/** Render into `el` (already empty). */
	render(el: HTMLElement): void;
	/** Called when the tab is hidden or the view closes. */
	destroy(): void;
	/** Optional badge text for the tab button (e.g. active downloads). */
	badge?(): string;
}

export type TabFactory = (plugin: YtDlpPlugin, view: YtDlpView) => PanelTab;

/** Registered tab factories, in display order. Milestones add tabs here. */
export const TAB_FACTORIES: Array<{ id: TabId; factory: TabFactory; available?: () => boolean }> = [];

export function registerTab(id: TabId, factory: TabFactory, available?: () => boolean): void {
	if (!TAB_FACTORIES.some((t) => t.id === id)) TAB_FACTORIES.push({ id, factory, available });
	const order: TabId[] = ["download", "search", "convert", "queue", "library", "hosts", "log"];
	TAB_FACTORIES.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

export class YtDlpView extends ItemView {
	private plugin: YtDlpPlugin;
	private tabs: PanelTab[] = [];
	private current: PanelTab | null = null;
	private tabBar!: HTMLElement;
	private body!: HTMLElement;
	private activeId: TabId;

	constructor(leaf: WorkspaceLeaf, plugin: YtDlpPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.activeId = plugin.state.lastTab ?? "download";
	}

	override getViewType(): string {
		return VIEW_TYPE_YTDLP;
	}

	override getDisplayText(): string {
		return "yt-dlp interface";
	}

	override getIcon(): string {
		return "download";
	}

	override async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass("ytdlp-view");
		this.tabBar = root.createDiv({ cls: "ytdlp-tabbar", attr: { role: "tablist" } });
		this.body = root.createDiv({ cls: "ytdlp-tabbody" });
		this.tabs = TAB_FACTORIES.filter((t) => !t.available || t.available()).map((t) => t.factory(this.plugin, this));
		this.paintTabBar();
		this.show(this.tabs.some((t) => t.id === this.activeId) ? this.activeId : "download");
		this.registerEvent(this.app.workspace.on("css-change", () => this.paintTabBar()));
	}

	override async onClose(): Promise<void> {
		this.current?.destroy();
		this.current = null;
	}

	get activeTab(): TabId {
		return this.activeId;
	}

	tab<T extends PanelTab>(id: TabId): T | undefined {
		return this.tabs.find((t) => t.id === id) as T | undefined;
	}

	paintTabBar(): void {
		if (!this.tabBar) return;
		this.tabBar.empty();
		for (const t of this.tabs) {
			const b = this.tabBar.createEl("button", { cls: "ytdlp-tab clickable-icon", attr: { role: "tab", "aria-label": t.title, type: "button" } });
			b.dataset.ytdlpTab = t.id;
			if (t.id === this.activeId) {
				b.addClass("is-active");
				b.setAttr("aria-selected", "true");
			}
			setIcon(b.createSpan({ cls: "ytdlp-tab-icon" }), t.icon);
			b.createSpan({ cls: "ytdlp-tab-label", text: t.title });
			const badge = t.badge?.();
			if (badge) b.createSpan({ cls: "ytdlp-tab-badge", text: badge });
			b.addEventListener("click", () => this.show(t.id));
		}
	}

	show(id: TabId): void {
		const tab = this.tabs.find((t) => t.id === id);
		if (!tab) return;
		this.current?.destroy();
		this.activeId = id;
		this.plugin.state.lastTab = id;
		void this.plugin.savePersisted();
		this.body.empty();
		this.body.dataset.ytdlpActiveTab = id;
		this.current = tab;
		tab.render(this.body);
		this.paintTabBar();
	}
}
