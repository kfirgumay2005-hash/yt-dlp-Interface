/**
 * Minimal stand-in for the `obsidian` module so modules that import it can be loaded in tests.
 * Only what is touched at import time (or by the tested code) needs to exist.
 */

export class Plugin {}
export class PluginSettingTab {}
export class Modal {}
export class SuggestModal {}
export class Setting {}
export class Notice {}
export class FileSystemAdapter {}
export function setIcon(): void {}
export function debounce<T extends (...args: never[]) => unknown>(fn: T): T & { cancel(): void } {
	const f = ((...args: Parameters<T>) => fn(...args)) as T & { cancel(): void };
	f.cancel = () => {};
	return f;
}
export class App {}
export class Component {}
export class ItemView {}
export class MarkdownView {}
export class MarkdownRenderChild {}
export class Menu {}
export class TFile {}
export class TFolder {}
export class TAbstractFile {}
export class FuzzySuggestModal {}
export class AbstractInputSuggest {}
export const Platform = { isWin: process.platform === "win32", isMacOS: process.platform === "darwin", isDesktopApp: true };
export function requestUrl(): never {
	throw new Error("requestUrl is not available in tests");
}
export function normalizePath(p: string): string {
	return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}
export function prepareFuzzySearch(q: string) {
	return (text: string) => (text.toLowerCase().includes(q.toLowerCase()) ? { score: 0, matches: [] } : null);
}
export function prepareSimpleSearch(q: string) {
	return prepareFuzzySearch(q);
}
export class Scope {}
export class WorkspaceLeaf {}
export class Editor {}
export class MarkdownPostProcessorContext {}
export function sanitizeHTMLToDom(): DocumentFragment {
	throw new Error("not in tests");
}
export function getIcon(): null {
	return null;
}
export function addIcon(): void {}
export function setTooltip(): void {}
export const moment = () => ({ format: () => "" });
export function stringifyYaml(o: unknown): string {
	return JSON.stringify(o);
}
export function parseYaml(s: string): unknown {
	return JSON.parse(s);
}
export class Keymap {
	static isModEvent(): boolean {
		return false;
	}
}
export class Events {}
export class Vault {}
export const editorInfoField = {};
export const editorLivePreviewField = {};
export function requireApiVersion(): boolean {
	return false;
}
