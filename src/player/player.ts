/**
 * The in-note player: HTML5 <video> plus a synced <audio> when video and audio are separate
 * streams (YouTube's high qualities, and offline copies). Controls: seek with buffered bar,
 * volume (remembered), speed, quality (keeps position), picture-in-picture, fullscreen and
 * keyboard shortcuts (Space/K, J/L, ←/→, ↑/↓, M, F, P, 0–9). Respects start/end.
 */

import { Menu, setIcon } from "obsidian";
import { formatDuration } from "../core/timecode.ts";
import type YtDlpPlugin from "../main.ts";

export interface PlayerSource {
	video: string;
	audio?: string;
}

export interface PlayerOptions {
	plugin: YtDlpPlugin;
	title: string;
	poster?: string;
	start?: number;
	end?: number;
	/** Called when the user presses play; returns the sources (resolving streams may take a moment). */
	load: (height: number) => Promise<PlayerSource & { heights?: number[]; height?: number }>;
	/** Show a quality menu (streams only). */
	qualities?: boolean;
	/** Extra buttons on the poster and the control bar, e.g. "Save offline", "Open on YouTube". */
	actions?: Array<{ icon: string; label: string; run: () => void }>;
	/** Shown when loading fails. */
	fallback?: { label: string; run: () => void };
	/** A message instead of playing (e.g. "YouTube is blocked in your hosts file") with actions. */
	blocked?: () => { message: string; actions: Array<{ label: string; run: () => void }> } | null;
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export class MediaPlayer {
	private opts: PlayerOptions;
	private root: HTMLElement;
	private video: HTMLVideoElement | null = null;
	private audio: HTMLAudioElement | null = null;
	private stage!: HTMLElement;
	private bar!: HTMLElement;
	private disposers: Array<() => void> = [];
	private syncTimer = 0;
	private height: number;
	private heights: number[] = [];
	private loading = false;
	private destroyed = false;

	constructor(container: HTMLElement, opts: PlayerOptions) {
		this.opts = opts;
		this.height = opts.plugin.settings.playerQuality;
		this.root = container.createDiv({ cls: "ytdlp-player", attr: { tabindex: "0", role: "region", "aria-label": `Video player: ${opts.title}` } });
		this.renderPoster();
		this.on(this.root, "keydown", (e) => this.onKey(e as KeyboardEvent));
	}

	get element(): HTMLElement {
		return this.root;
	}

	destroy(): void {
		this.destroyed = true;
		window.clearInterval(this.syncTimer);
		for (const d of this.disposers.splice(0)) d();
		for (const m of [this.video, this.audio]) {
			if (!m) continue;
			m.pause();
			m.removeAttribute("src");
			m.load();
		}
		this.root.remove();
	}

	private on(target: EventTarget, type: string, fn: (e: Event) => void): void {
		target.addEventListener(type, fn);
		this.disposers.push(() => target.removeEventListener(type, fn));
	}

	// ---------------------------------------------------------------- poster

	private renderPoster(): void {
		const r = this.root;
		r.empty();
		r.removeClass("is-playing");
		const poster = r.createDiv({ cls: "ytdlp-player-poster" });
		if (this.opts.poster) poster.createEl("img", { attr: { src: this.opts.poster, alt: "", referrerpolicy: "no-referrer", loading: "lazy", draggable: "false" } });
		poster.createDiv({ cls: "ytdlp-player-title", text: this.opts.title });
		const blocked = this.opts.blocked?.();
		if (blocked) {
			const b = poster.createDiv({ cls: "ytdlp-player-message" });
			b.createDiv({ text: blocked.message });
			const row = b.createDiv({ cls: "ytdlp-player-message-actions" });
			for (const a of blocked.actions) {
				const btn = row.createEl("button", { text: a.label });
				btn.addEventListener("click", (e) => {
					e.stopPropagation();
					a.run();
				});
			}
			return;
		}
		const play = poster.createEl("button", { cls: "ytdlp-player-big-play", attr: { "aria-label": "Play", type: "button" } });
		setIcon(play, "play");
		this.on(play, "click", (e) => {
			e.stopPropagation();
			void this.start();
		});
		this.on(poster, "dblclick", () => void this.start());
		if (this.opts.actions?.length) {
			const row = poster.createDiv({ cls: "ytdlp-player-poster-actions" });
			for (const a of this.opts.actions) {
				const b = row.createEl("button", { cls: "ytdlp-player-chip", attr: { type: "button", "aria-label": a.label } });
				setIcon(b.createSpan(), a.icon);
				b.createSpan({ text: a.label });
				b.addEventListener("click", (e) => {
					e.stopPropagation();
					a.run();
				});
			}
		}
	}

	private renderError(message: string): void {
		const r = this.root;
		r.empty();
		const box = r.createDiv({ cls: "ytdlp-player-poster ytdlp-player-error" });
		if (this.opts.poster) box.createEl("img", { attr: { src: this.opts.poster, alt: "", referrerpolicy: "no-referrer" } });
		const msg = box.createDiv({ cls: "ytdlp-player-message" });
		msg.createDiv({ text: `Can't play this here: ${message}` });
		const row = msg.createDiv({ cls: "ytdlp-player-message-actions" });
		if (this.opts.fallback) {
			const b = row.createEl("button", { text: this.opts.fallback.label, cls: "mod-cta" });
			b.addEventListener("click", () => this.opts.fallback!.run());
		}
		const retry = row.createEl("button", { text: "Try again" });
		retry.addEventListener("click", () => void this.start());
	}

	// ---------------------------------------------------------------- playback

	private async start(resumeAt?: number, autoplay = true): Promise<void> {
		if (this.loading || this.destroyed) return;
		this.loading = true;
		const r = this.root;
		r.addClass("is-loading");
		const spinner = r.createDiv({ cls: "ytdlp-player-spinner" });
		setIcon(spinner, "loader");
		spinner.addClass("ytdlp-spin");
		try {
			const src = await this.opts.load(this.height);
			if (this.destroyed) return;
			if (src.heights?.length) this.heights = src.heights.filter((h) => h >= 144);
			if (src.height) this.height = src.height;
			this.mountMedia(src, resumeAt ?? this.opts.start ?? 0, autoplay);
		} catch (e) {
			if (!this.destroyed) this.renderError((e as Error).message);
		} finally {
			this.loading = false;
			r.removeClass("is-loading");
			spinner.remove();
		}
	}

	private mountMedia(src: PlayerSource, at: number, autoplay: boolean): void {
		window.clearInterval(this.syncTimer);
		for (const m of [this.video, this.audio]) m?.pause();
		const r = this.root;
		r.empty();
		r.addClass("is-playing");
		this.stage = r.createDiv({ cls: "ytdlp-player-stage" });
		const v = this.stage.createEl("video", { attr: { playsinline: "", preload: "auto" } });
		v.src = src.video;
		this.video = v;
		this.audio = null;
		if (src.audio) {
			const a = this.stage.createEl("audio", { attr: { preload: "auto" } });
			a.src = src.audio;
			v.muted = true;
			this.audio = a;
		}
		this.applyVolume();
		v.addEventListener("loadedmetadata", () => {
			if (at > 0) this.seek(at);
			if (autoplay) void this.play();
		}, { once: true });
		this.wireSync();
		this.renderControls();
		this.on(v, "click", () => this.togglePlay());
		this.on(v, "dblclick", () => this.toggleFullscreen());
		this.on(v, "error", () => this.renderError(v.error?.message || "the stream couldn't be loaded"));
		r.focus({ preventScroll: true });
	}

	private master(): HTMLMediaElement {
		return this.video!;
	}

	private sound(): HTMLMediaElement {
		return this.audio ?? this.video!;
	}

	private wireSync(): void {
		const v = this.video!;
		const a = this.audio;
		const end = this.opts.end;
		this.on(v, "timeupdate", () => {
			if (end !== undefined && v.currentTime >= end && !v.paused) v.pause();
			this.paintTime();
		});
		this.on(v, "progress", () => this.paintTime());
		this.on(v, "play", () => this.paintPlay());
		this.on(v, "pause", () => this.paintPlay());
		this.on(v, "ended", () => this.paintPlay());
		if (!a) return;
		this.on(v, "play", () => void a.play().catch(() => {}));
		this.on(v, "pause", () => a.pause());
		this.on(v, "waiting", () => a.pause());
		this.on(v, "playing", () => {
			a.currentTime = v.currentTime;
			void a.play().catch(() => {});
		});
		this.on(v, "seeking", () => (a.currentTime = v.currentTime));
		this.on(v, "ratechange", () => (a.playbackRate = v.playbackRate));
		this.on(a, "waiting", () => {
			if (!v.paused) {
				v.pause();
				const resume = () => {
					a.removeEventListener("canplay", resume);
					void v.play();
				};
				a.addEventListener("canplay", resume);
			}
		});
		// Keep them together: correct drift larger than 0.25 s.
		this.syncTimer = window.setInterval(() => {
			if (v.paused || v.seeking) return;
			if (Math.abs(a.currentTime - v.currentTime) > 0.25) a.currentTime = v.currentTime;
		}, 500);
	}

	async play(): Promise<void> {
		try {
			await this.master().play();
		} catch {
			// Autoplay can be refused until the user interacts; the play button still works.
		}
	}

	togglePlay(): void {
		const v = this.video;
		if (!v) {
			void this.start();
			return;
		}
		if (v.paused) void this.play();
		else v.pause();
	}

	seek(t: number): void {
		const v = this.video;
		if (!v) return;
		const max = Number.isFinite(v.duration) ? v.duration : t;
		v.currentTime = Math.max(0, Math.min(max, t));
		if (this.audio) this.audio.currentTime = v.currentTime;
		this.paintTime();
	}

	private setVolume(vol: number): void {
		const s = this.opts.plugin.settings;
		s.playerVolume = Math.max(0, Math.min(1, Math.round(vol * 100) / 100));
		s.playerMuted = s.playerVolume === 0 ? true : false;
		void this.opts.plugin.saveSettings();
		this.applyVolume();
	}

	private toggleMute(): void {
		const s = this.opts.plugin.settings;
		s.playerMuted = !s.playerMuted;
		if (!s.playerMuted && s.playerVolume === 0) s.playerVolume = 0.5;
		void this.opts.plugin.saveSettings();
		this.applyVolume();
	}

	private applyVolume(): void {
		const s = this.opts.plugin.settings;
		const snd = this.sound();
		snd.volume = s.playerVolume;
		snd.muted = s.playerMuted;
		if (this.audio && this.video) this.video.muted = true;
		this.paintVolume();
	}

	private async setQuality(h: number): Promise<void> {
		const at = this.video?.currentTime ?? 0;
		const wasPlaying = !!this.video && !this.video.paused;
		this.height = h;
		await this.start(at, wasPlaying);
	}

	private setSpeed(rate: number): void {
		const v = this.video;
		if (!v) return;
		v.playbackRate = rate;
		if (this.audio) this.audio.playbackRate = rate;
		this.paintSpeed();
	}

	private async togglePip(): Promise<void> {
		const v = this.video;
		if (!v) return;
		try {
			if (document.pictureInPictureElement) await document.exitPictureInPicture();
			else await v.requestPictureInPicture();
		} catch {
			// Not available (e.g. before metadata loaded).
		}
	}

	private toggleFullscreen(): void {
		if (document.fullscreenElement) void document.exitFullscreen();
		else void this.root.requestFullscreen().catch(() => {});
	}

	// ---------------------------------------------------------------- controls

	private els: Record<string, HTMLElement> = {};

	private renderControls(): void {
		const bar = this.root.createDiv({ cls: "ytdlp-player-controls" });
		this.bar = bar;
		const seek = bar.createDiv({ cls: "ytdlp-player-seek", attr: { role: "slider", "aria-label": "Seek", tabindex: "-1" } });
		const buffered = seek.createDiv({ cls: "ytdlp-player-buffered" });
		const played = seek.createDiv({ cls: "ytdlp-player-played" });
		const handle = seek.createDiv({ cls: "ytdlp-player-handle" });
		this.els = { buffered, played, handle, seek };
		const pick = (e: PointerEvent) => {
			const rect = seek.getBoundingClientRect();
			const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
			const d = this.video?.duration;
			if (d && Number.isFinite(d)) this.seek(f * d);
		};
		this.on(seek, "pointerdown", (e) => {
			const pe = e as PointerEvent;
			seek.setPointerCapture(pe.pointerId);
			pick(pe);
			const move = (ev: Event) => pick(ev as PointerEvent);
			const up = () => {
				seek.removeEventListener("pointermove", move);
				seek.removeEventListener("pointerup", up);
			};
			seek.addEventListener("pointermove", move);
			seek.addEventListener("pointerup", up);
		});

		const row = bar.createDiv({ cls: "ytdlp-player-row" });
		const btn = (icon: string, label: string, fn: (e: MouseEvent) => void, key: string) => {
			const b = row.createEl("button", { cls: "ytdlp-player-btn", attr: { "aria-label": label, type: "button" } });
			setIcon(b, icon);
			b.addEventListener("click", (e) => {
				e.stopPropagation();
				fn(e);
			});
			this.els[key] = b;
			return b;
		};
		btn("play", "Play (k)", () => this.togglePlay(), "play");
		btn("volume-2", "Mute (m)", () => this.toggleMute(), "mute");
		const vol = row.createEl("input", { cls: "ytdlp-player-volume", type: "range", attr: { min: "0", max: "1", step: "0.05", "aria-label": "Volume" } });
		vol.addEventListener("input", () => this.setVolume(Number(vol.value)));
		vol.addEventListener("click", (e) => e.stopPropagation());
		this.els.volume = vol;
		this.els.time = row.createDiv({ cls: "ytdlp-player-time" });
		row.createDiv({ cls: "ytdlp-spacer" });
		const speed = btn("gauge", "Speed", (e) => {
			const m = new Menu();
			for (const s of SPEEDS) m.addItem((i) => i.setTitle(`${s}×`).setChecked(this.video?.playbackRate === s).onClick(() => this.setSpeed(s)));
			m.showAtMouseEvent(e);
		}, "speed");
		speed.addClass("has-text");
		if (this.opts.qualities) {
			const q = btn("settings-2", "Quality", (e) => {
				const m = new Menu();
				const list = this.heights.length ? [...new Set(this.heights)] : [1080, 720, 480, 360];
				for (const h of list) m.addItem((i) => i.setTitle(`${h}p`).setChecked(this.height === h).onClick(() => void this.setQuality(h)));
				m.showAtMouseEvent(e);
			}, "quality");
			q.addClass("has-text");
		}
		for (const a of this.opts.actions ?? []) btn(a.icon, a.label, () => a.run(), `action-${a.label}`);
		btn("picture-in-picture-2", "Picture in picture (p)", () => void this.togglePip(), "pip");
		btn("maximize", "Fullscreen (f)", () => this.toggleFullscreen(), "fs");
		this.paintPlay();
		this.paintVolume();
		this.paintSpeed();
		this.paintTime();
	}

	private paintPlay(): void {
		const b = this.els.play;
		if (!b || !this.video) return;
		setIcon(b, this.video.paused ? "play" : "pause");
		b.setAttr("aria-label", this.video.paused ? "Play (k)" : "Pause (k)");
		this.root.toggleClass("is-paused", this.video.paused);
	}

	private paintVolume(): void {
		const s = this.opts.plugin.settings;
		const b = this.els.mute;
		if (b) setIcon(b, s.playerMuted || s.playerVolume === 0 ? "volume-x" : s.playerVolume < 0.5 ? "volume-1" : "volume-2");
		const v = this.els.volume as HTMLInputElement | undefined;
		if (v) v.value = String(s.playerMuted ? 0 : s.playerVolume);
	}

	private paintSpeed(): void {
		const b = this.els.speed;
		if (!b || !this.video) return;
		const rate = this.video.playbackRate;
		b.empty();
		b.setText(rate === 1 ? "1×" : `${rate}×`);
		const q = this.els.quality;
		if (q) {
			q.empty();
			q.setText(`${this.height}p`);
		}
	}

	private paintTime(): void {
		const v = this.video;
		if (!v || !this.els.time) return;
		const d = Number.isFinite(v.duration) ? v.duration : 0;
		this.els.time.setText(`${formatDuration(v.currentTime) || "0:00"} / ${d ? formatDuration(d) : "–:––"}`);
		const pct = d ? (v.currentTime / d) * 100 : 0;
		this.els.played.style.width = `${pct}%`;
		this.els.handle.style.left = `${pct}%`;
		let buf = 0;
		for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5) buf = Math.max(buf, v.buffered.end(i));
		this.els.buffered.style.width = `${d ? (buf / d) * 100 : 0}%`;
	}

	private onKey(e: KeyboardEvent): void {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		const v = this.video;
		const k = e.key;
		const handled = (fn: () => void) => {
			e.preventDefault();
			e.stopPropagation();
			fn();
		};
		if (k === " " || k === "k" || k === "K") return handled(() => this.togglePlay());
		if (!v) return;
		const d = Number.isFinite(v.duration) ? v.duration : 0;
		if (k === "j" || k === "J") return handled(() => this.seek(v.currentTime - 10));
		if (k === "l" || k === "L") return handled(() => this.seek(v.currentTime + 10));
		if (k === "ArrowLeft") return handled(() => this.seek(v.currentTime - 5));
		if (k === "ArrowRight") return handled(() => this.seek(v.currentTime + 5));
		if (k === "ArrowUp") return handled(() => this.setVolume(this.opts.plugin.settings.playerVolume + 0.05));
		if (k === "ArrowDown") return handled(() => this.setVolume(this.opts.plugin.settings.playerVolume - 0.05));
		if (k === "m" || k === "M") return handled(() => this.toggleMute());
		if (k === "f" || k === "F") return handled(() => this.toggleFullscreen());
		if (k === "p" || k === "P") return handled(() => void this.togglePip());
		if (/^[0-9]$/.test(k) && d) return handled(() => this.seek((Number(k) / 10) * d));
	}
}
