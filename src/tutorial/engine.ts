/**
 * Runs tutorials: highlights the real UI element of each step, explains it in a small card, and
 * waits for the user to do the action (or press Next / Back / Skip). Progress is saved, so an
 * interrupted tutorial can be resumed after a reload.
 */

import { Notice, setIcon } from "obsidian";
import { log } from "../core/log.ts";
import { clearResume, markCompleted, markOffered, setResume, type TutorialOffer } from "../core/tutorialProgress.ts";
import type YtDlpPlugin from "../main.ts";
import type { TargetSpec, TutorialDef, TutorialStep } from "./types.ts";

const TARGET_WAIT_MS = 4000;
const MARGIN = 12;

interface ActiveRun {
	def: TutorialDef;
	index: number;
	target: HTMLElement | null;
	/** Bumped on every step change so stale async work is ignored. */
	token: number;
	cleanupStep: Array<() => void>;
}

export class TutorialEngine {
	private plugin: YtDlpPlugin;
	private defs: TutorialDef[];
	private run: ActiveRun | null = null;
	private layer: HTMLElement | null = null;
	private ring: HTMLElement | null = null;
	private card: HTMLElement | null = null;
	private rafId = 0;
	private tokenSeq = 0;

	constructor(plugin: YtDlpPlugin, defs: TutorialDef[]) {
		this.plugin = plugin;
		this.defs = defs;
	}

	/** Tutorials whose feature is available on this machine. */
	available(): TutorialDef[] {
		return this.defs.filter((d) => !d.isAvailable || d.isAvailable());
	}

	get(id: string): TutorialDef | undefined {
		return this.defs.find((d) => d.id === id);
	}

	isRunning(): boolean {
		return this.run !== null;
	}

	async start(id: string, fromStep = 0): Promise<void> {
		const def = this.get(id);
		if (!def) {
			new Notice(`Unknown tutorial: ${id}`);
			return;
		}
		if (this.run) this.teardown();
		this.plugin.state.tutorials = markOffered(this.plugin.state.tutorials, def);
		this.run = { def, index: Math.min(Math.max(fromStep, 0), def.steps.length - 1), target: null, token: 0, cleanupStep: [] };
		this.mountLayer();
		await this.showStep();
	}

	/** Stop the tutorial. `completed` marks it done; otherwise its position is kept for resuming. */
	async stop(completed: boolean): Promise<void> {
		const run = this.run;
		if (!run) return;
		this.teardown();
		const st = this.plugin.state.tutorials;
		this.plugin.state.tutorials = completed ? markCompleted(st, run.def) : clearResume(st);
		await this.plugin.savePersisted();
	}

	/** Called on unload: keep the position so the tutorial can be resumed next time. */
	suspend(): void {
		if (!this.run) return;
		this.plugin.state.tutorials = setResume(this.plugin.state.tutorials, this.run.def.id, this.run.index);
		this.teardown();
	}

	async next(): Promise<void> {
		const run = this.run;
		if (!run) return;
		if (run.index >= run.def.steps.length - 1) {
			await this.stop(true);
			new Notice(`Tutorial finished: ${run.def.title}`);
			return;
		}
		run.index++;
		await this.showStep();
	}

	async back(): Promise<void> {
		const run = this.run;
		if (!run || run.index === 0) return;
		run.index--;
		await this.showStep();
	}

	/** Offer tutorials for new or changed features with one notice. */
	offer(offers: TutorialOffer[]): void {
		if (offers.length === 0) return;
		const frag = document.createDocumentFragment();
		const wrap = frag.createDiv({ cls: "ytdlp-offer" });
		wrap.createDiv({ cls: "ytdlp-offer-title", text: offers.length === 1 ? "yt-dlp interface has something new" : "yt-dlp interface has new features" });
		const notice = new Notice(frag, 0);
		for (const o of offers) {
			const row = wrap.createDiv({ cls: "ytdlp-offer-row" });
			row.createSpan({ text: `${o.reason === "new" ? "New" : "Updated"}: ${o.title}` });
			const show = row.createEl("button", { cls: "mod-cta", text: "Show me" });
			show.addEventListener("click", (e) => {
				e.stopPropagation();
				notice.hide();
				void this.start(o.id);
			});
		}
		const later = wrap.createEl("button", { cls: "ytdlp-offer-later", text: "Later" });
		later.addEventListener("click", (e) => {
			e.stopPropagation();
			notice.hide();
		});
		// Offered once: "Later" (or just closing the notice) doesn't bring it back.
		for (const o of offers) {
			const def = this.get(o.id);
			if (def) this.plugin.state.tutorials = markOffered(this.plugin.state.tutorials, def);
		}
		void this.plugin.savePersisted();
	}

	/** Offer to continue a tutorial interrupted by a reload. */
	offerResume(): void {
		const resume = this.plugin.state.tutorials.resume;
		if (!resume) return;
		const def = this.get(resume.id);
		this.plugin.state.tutorials = clearResume(this.plugin.state.tutorials);
		void this.plugin.savePersisted();
		if (!def) return;
		const frag = document.createDocumentFragment();
		const wrap = frag.createDiv({ cls: "ytdlp-offer" });
		wrap.createDiv({ text: `Continue the tutorial “${def.title}”?` });
		const row = wrap.createDiv({ cls: "ytdlp-offer-row" });
		const notice = new Notice(frag, 15_000);
		const cont = row.createEl("button", { cls: "mod-cta", text: "Continue" });
		cont.addEventListener("click", (e) => {
			e.stopPropagation();
			notice.hide();
			void this.start(def.id, resume.step);
		});
		const no = row.createEl("button", { text: "No thanks" });
		no.addEventListener("click", (e) => {
			e.stopPropagation();
			notice.hide();
		});
	}

	// ---------------------------------------------------------------- rendering

	private mountLayer(): void {
		if (this.layer) return;
		this.layer = document.body.createDiv({ cls: "ytdlp-tutorial-layer" });
		this.ring = this.layer.createDiv({ cls: "ytdlp-tutorial-ring" });
		this.card = this.layer.createDiv({ cls: "ytdlp-tutorial-card", attr: { role: "dialog", "aria-live": "polite" } });
		const onKey = (e: KeyboardEvent) => {
			if (!this.run || !this.card) return;
			if (e.key === "Escape" && this.card.contains(document.activeElement)) {
				e.preventDefault();
				void this.stop(false);
			}
		};
		document.addEventListener("keydown", onKey, true);
		const onResize = () => this.position();
		window.addEventListener("resize", onResize);
		this.layerCleanup = () => {
			document.removeEventListener("keydown", onKey, true);
			window.removeEventListener("resize", onResize);
		};
		const loop = () => {
			this.position();
			this.rafId = window.requestAnimationFrame(loop);
		};
		this.rafId = window.requestAnimationFrame(loop);
	}

	private layerCleanup: (() => void) | null = null;

	private teardown(): void {
		if (this.run) for (const fn of this.run.cleanupStep.splice(0)) fn();
		this.run = null;
		window.cancelAnimationFrame(this.rafId);
		this.layerCleanup?.();
		this.layerCleanup = null;
		this.layer?.remove();
		this.layer = this.ring = this.card = null;
	}

	private resolveTarget(spec: TargetSpec | undefined): HTMLElement | null {
		if (!spec) return null;
		try {
			const el = typeof spec === "string" ? document.querySelector<HTMLElement>(spec) : spec(this.plugin);
			if (!el || !el.isConnected) return null;
			const r = el.getBoundingClientRect();
			return r.width > 0 || r.height > 0 ? el : null;
		} catch (e) {
			log.debug("Tutorial target lookup failed", e);
			return null;
		}
	}

	private async waitForTarget(step: TutorialStep, token: number): Promise<HTMLElement | null> {
		const start = Date.now();
		while (Date.now() - start < TARGET_WAIT_MS) {
			if (!this.run || this.run.token !== token) return null;
			const el = this.resolveTarget(step.target);
			if (el) return el;
			await new Promise((r) => window.setTimeout(r, 100));
		}
		return null;
	}

	private async showStep(): Promise<void> {
		const run = this.run;
		if (!run || !this.card) return;
		for (const fn of run.cleanupStep.splice(0)) fn();
		const token = ++this.tokenSeq;
		run.token = token;
		const step = run.def.steps[run.index];
		this.plugin.state.tutorials = setResume(this.plugin.state.tutorials, run.def.id, run.index);
		void this.plugin.savePersisted();

		try {
			await step.prepare?.(this.plugin);
		} catch (e) {
			log.warn(`Tutorial step setup failed (${run.def.id} #${run.index + 1})`, e);
		}
		if (!this.run || this.run.token !== token) return;

		this.renderCard(step, run, null, step.target ? "searching" : "none");
		const target = step.target ? await this.waitForTarget(step, token) : null;
		if (!this.run || this.run.token !== token) return;
		run.target = target;
		this.renderCard(step, run, target, step.target ? (target ? "found" : "missing") : "none");
		if (target) target.scrollIntoView({ block: "nearest", inline: "nearest" });
		this.armWait(step, run, token);
	}

	private armWait(step: TutorialStep, run: ActiveRun, token: number): void {
		const advance = () => {
			if (this.run && this.run.token === token) void this.next();
		};
		if (step.waitFor === "click") {
			const onClick = (e: MouseEvent) => {
				const t = this.run?.target;
				if (t && e.target instanceof Node && t.contains(e.target)) {
					// Let the click do its job first.
					window.setTimeout(advance, 150);
				}
			};
			document.addEventListener("click", onClick, true);
			run.cleanupStep.push(() => document.removeEventListener("click", onClick, true));
		} else if (typeof step.waitFor === "function") {
			const check = step.waitFor;
			const id = window.setInterval(() => {
				try {
					if (check(this.plugin, this.run?.target ?? null)) {
						window.clearInterval(id);
						advance();
					}
				} catch (e) {
					log.debug("Tutorial wait check failed", e);
				}
			}, 250);
			run.cleanupStep.push(() => window.clearInterval(id));
		}
	}

	private renderCard(step: TutorialStep, run: ActiveRun, target: HTMLElement | null, targetState: "none" | "searching" | "found" | "missing"): void {
		const card = this.card;
		if (!card) return;
		card.empty();
		const head = card.createDiv({ cls: "ytdlp-tutorial-head" });
		head.createDiv({ cls: "ytdlp-tutorial-kicker", text: `${run.def.title} · ${run.index + 1} of ${run.def.steps.length}` });
		const close = head.createEl("button", { cls: "ytdlp-tutorial-close clickable-icon", attr: { "aria-label": "Skip tutorial", type: "button" } });
		setIcon(close, "x");
		close.addEventListener("click", () => void this.stop(false));

		card.createDiv({ cls: "ytdlp-tutorial-title", text: step.title });
		card.createDiv({ cls: "ytdlp-tutorial-body", text: step.body });
		if (step.waitFor && step.actionHint) card.createDiv({ cls: "ytdlp-tutorial-hint", text: step.actionHint });
		if (targetState === "missing") {
			card.createDiv({ cls: "ytdlp-tutorial-hint is-muted", text: "(The highlighted item isn't on screen right now — you can continue with Next.)" });
		}

		const progress = card.createDiv({ cls: "ytdlp-tutorial-dots" });
		for (let i = 0; i < run.def.steps.length; i++) progress.createSpan({ cls: i === run.index ? "is-active" : "" });

		const actions = card.createDiv({ cls: "ytdlp-tutorial-actions" });
		const skip = actions.createEl("button", { cls: "ytdlp-tutorial-skip", text: "Skip", attr: { type: "button" } });
		skip.addEventListener("click", () => void this.stop(false));
		actions.createDiv({ cls: "ytdlp-tutorial-spacer" });
		const back = actions.createEl("button", { text: "Back", attr: { type: "button" } });
		back.disabled = run.index === 0;
		back.addEventListener("click", () => void this.back());
		const last = run.index === run.def.steps.length - 1;
		const next = actions.createEl("button", { cls: "mod-cta", text: last ? "Done" : "Next", attr: { type: "button" } });
		next.addEventListener("click", () => void this.next());

		this.ring?.toggleClass("is-hidden", !target);
		this.layer?.toggleClass("has-target", !!target);
		this.position();
	}

	/** Place the ring around the target and the card next to it, inside the viewport. */
	private position(): void {
		const run = this.run;
		const card = this.card;
		const ring = this.ring;
		if (!run || !card || !ring) return;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const cw = card.offsetWidth;
		const ch = card.offsetHeight;
		const t = run.target && run.target.isConnected ? run.target : null;
		if (!t) {
			ring.addClass("is-hidden");
			card.style.left = `${Math.round((vw - cw) / 2)}px`;
			card.style.top = `${Math.round((vh - ch) / 2)}px`;
			return;
		}
		const r = t.getBoundingClientRect();
		const pad = 4;
		ring.removeClass("is-hidden");
		ring.style.left = `${r.left - pad}px`;
		ring.style.top = `${r.top - pad}px`;
		ring.style.width = `${r.width + pad * 2}px`;
		ring.style.height = `${r.height + pad * 2}px`;

		let top: number;
		let left: number;
		if (r.bottom + MARGIN + ch <= vh) top = r.bottom + MARGIN;
		else if (r.top - MARGIN - ch >= 0) top = r.top - MARGIN - ch;
		else top = Math.max(MARGIN, Math.min(vh - ch - MARGIN, r.top));
		const besideNeeded = top < r.bottom && top + ch > r.top;
		if (besideNeeded) {
			left = r.right + MARGIN + cw <= vw ? r.right + MARGIN : r.left - MARGIN - cw;
		} else {
			left = r.left + r.width / 2 - cw / 2;
		}
		left = Math.max(MARGIN, Math.min(vw - cw - MARGIN, left));
		top = Math.max(MARGIN, Math.min(vh - ch - MARGIN, top));
		card.style.left = `${Math.round(left)}px`;
		card.style.top = `${Math.round(top)}px`;
	}
}
