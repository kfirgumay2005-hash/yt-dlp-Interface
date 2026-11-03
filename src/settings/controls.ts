/**
 * Builders for the common kinds of settings (toggle, text, number, dropdown, text area) so each
 * one is a single declarative entry in the registry.
 */

import { debounce } from "obsidian";
import type { SettingKey, YtDlpSettings } from "../core/settings.ts";
import type YtDlpPlugin from "../main.ts";
import type { CategoryId } from "./categories.ts";
import type { SettingDef, SettingRenderContext } from "./registry.ts";

type KeysOfType<T> = { [K in SettingKey]: YtDlpSettings[K] extends T ? K : never }[SettingKey];

interface Base {
	category: CategoryId;
	name: string;
	desc: string;
	keywords?: string[];
	platforms?: string[];
	/** Called after the value is saved. */
	onChange?: (plugin: YtDlpPlugin, ctx: SettingRenderContext) => void | Promise<void>;
	/** Re-render the settings view after a change (when other rows depend on this value). */
	refreshOnChange?: boolean;
}

function set(plugin: YtDlpPlugin, key: SettingKey, value: unknown): void {
	(plugin.settings as unknown as Record<string, unknown>)[key] = value;
}

async function after(b: Base, ctx: SettingRenderContext): Promise<void> {
	await ctx.plugin.saveSettings();
	await b.onChange?.(ctx.plugin, ctx);
	if (b.refreshOnChange) ctx.refresh();
}

export function toggle(key: KeysOfType<boolean>, b: Base): SettingDef {
	return {
		id: key,
		keys: [key],
		keywords: b.keywords ?? [],
		...b,
		render: (ctx) => {
			ctx.setting.addToggle((t) =>
				t.setValue(ctx.plugin.settings[key] as boolean).onChange(async (v) => {
					set(ctx.plugin, key, v);
					await after(b, ctx);
				}),
			);
		},
	};
}

export function text(key: KeysOfType<string>, b: Base & { placeholder?: string; monospace?: boolean; validate?: (v: string) => string | null }): SettingDef {
	return {
		id: key,
		keys: [key],
		keywords: b.keywords ?? [],
		...b,
		render: (ctx) => {
			const err = ctx.containerEl.createDiv({ cls: "ytdlp-setting-error" });
			const save = debounce(async (v: string) => {
				const problem = b.validate?.(v) ?? null;
				err.setText(problem ?? "");
				if (problem) return;
				set(ctx.plugin, key, v);
				await after(b, ctx);
			}, 400, true);
			ctx.onCleanup(() => save.run());
			ctx.setting.addText((t) => {
				t.setPlaceholder(b.placeholder ?? "").setValue(ctx.plugin.settings[key] as string).onChange((v) => save(v));
				if (b.monospace) t.inputEl.addClass("ytdlp-mono");
			});
		},
	};
}

export function textArea(key: KeysOfType<string>, b: Base & { placeholder?: string; rows?: number }): SettingDef {
	return {
		id: key,
		keys: [key],
		keywords: b.keywords ?? [],
		className: "ytdlp-textarea-row",
		...b,
		render: (ctx) => {
			const save = debounce(async (v: string) => {
				set(ctx.plugin, key, v);
				await after(b, ctx);
			}, 400, true);
			ctx.onCleanup(() => save.run());
			ctx.setting.addTextArea((t) => {
				t.setPlaceholder(b.placeholder ?? "").setValue(ctx.plugin.settings[key] as string).onChange((v) => save(v));
				t.inputEl.rows = b.rows ?? 4;
				t.inputEl.addClass("ytdlp-mono");
			});
		},
	};
}

export function number(key: KeysOfType<number>, b: Base & { min: number; max: number; step?: number; unit?: string }): SettingDef {
	return {
		id: key,
		keys: [key],
		keywords: b.keywords ?? [],
		...b,
		render: (ctx) => {
			const err = ctx.containerEl.createDiv({ cls: "ytdlp-setting-error" });
			ctx.setting.addText((t) => {
				t.inputEl.type = "number";
				t.inputEl.min = String(b.min);
				t.inputEl.max = String(b.max);
				t.inputEl.step = String(b.step ?? 1);
				t.inputEl.addClass("ytdlp-number");
				t.setValue(String(ctx.plugin.settings[key])).onChange(async (v) => {
					const n = Number(v);
					if (!Number.isFinite(n) || n < b.min || n > b.max) {
						err.setText(`Enter a number from ${b.min} to ${b.max}.`);
						return;
					}
					err.setText("");
					set(ctx.plugin, key, n);
					await after(b, ctx);
				});
			});
			if (b.unit) ctx.setting.controlEl.createSpan({ cls: "ytdlp-unit", text: b.unit });
		},
	};
}

export function dropdown<K extends KeysOfType<string>>(key: K, b: Base & { options: Array<[string, string]> }): SettingDef {
	return {
		id: key,
		keys: [key],
		keywords: b.keywords ?? [],
		...b,
		render: (ctx) => {
			ctx.setting.addDropdown((d) => {
				for (const [v, label] of b.options) d.addOption(v, label);
				d.setValue(ctx.plugin.settings[key] as string).onChange(async (v) => {
					set(ctx.plugin, key, v);
					await after(b, ctx);
				});
			});
		},
	};
}
