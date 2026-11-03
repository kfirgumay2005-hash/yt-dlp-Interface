/**
 * Note templates: {{embed}} {{title}} {{url}} {{channel}} {{date}} {{duration}} {{file}} {{link}}
 * and friends, plus Markdown escaping for link text. Pure.
 */

export interface TemplateVars {
	embed: string;
	title: string;
	url: string;
	channel: string;
	date: string;
	duration: string;
	/** Vault path (or absolute path) of the main file. */
	file: string;
	/** Non-embed link to the file. */
	link: string;
	preset: string;
	[k: string]: string;
}

export const DEFAULT_INSERT_TEMPLATE = "{{embed}}\nSource: [{{title}}]({{url}})";
export const DEFAULT_REPLACE_TEMPLATE = "{{embed}}\n[{{title}}]({{url}})";
export const DEFAULT_NOTE_TEMPLATE = `---
title: "{{title_yaml}}"
source: {{url}}
channel: "{{channel_yaml}}"
duration: "{{duration}}"
downloaded: {{date}}
file: "[[{{file}}]]"
tags: [video]
---

{{embed}}

Source: [{{title}}]({{url}})
`;

export const TEMPLATE_HELP = "Variables: {{embed}} {{title}} {{url}} {{channel}} {{date}} {{duration}} {{file}} {{link}} {{preset}}";

/** Replace {{name}} placeholders. Unknown names are left as they are. Surrounding spaces allowed. */
export function renderTemplate(template: string, vars: Partial<TemplateVars>): string {
	return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, name: string) => {
		const key = name.toLowerCase();
		if (key.endsWith("_yaml")) {
			// An explicit raw value (e.g. the unescaped title) wins over the base variable.
			const raw = vars[key] ?? vars[key.slice(0, -5)];
			return raw === undefined ? whole : yamlString(raw);
		}
		const v = vars[key];
		return v === undefined ? whole : v;
	});
}

/** Text that is safe inside [...] of a Markdown link. */
export function escapeLinkText(s: string): string {
	return s.replace(/\\/g, "\\\\").replace(/([[\]])/g, "\\$1").replace(/\r?\n/g, " ");
}

/** A URL that is safe inside (...) of a Markdown link. */
export function escapeLinkUrl(u: string): string {
	return u.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** Contents for a double-quoted YAML string. */
export function yamlString(s: string): string {
	return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
}

/** Local date as YYYY-MM-DD. */
export function isoDate(d = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Variables with Markdown-safe title/url (for templates that build links). */
export function linkSafeVars(v: TemplateVars): TemplateVars {
	return { ...v, title: escapeLinkText(v.title), url: escapeLinkUrl(v.url), channel: v.channel };
}

/** Insert `text` at line/ch of `doc`, putting it on its own line(s). Returns the new document. */
export function insertAt(doc: string, line: number, ch: number, text: string): string {
	const lines = doc.split("\n");
	const l = Math.min(Math.max(0, line), lines.length - 1);
	const cur = lines[l] ?? "";
	const c = Math.min(Math.max(0, ch), cur.length);
	const before = cur.slice(0, c);
	const after = cur.slice(c);
	const pre = before.trim() ? `${before}\n` : before;
	const post = after.trim() ? `\n${after}` : after;
	lines[l] = `${pre}${text}${post}`;
	return lines.join("\n");
}

/**
 * Replace the occurrence of `needle` closest to `nearLine` with `replacement`.
 * Returns null when the needle isn't in the document any more.
 */
export function replaceNearest(doc: string, needle: string, replacement: string, nearLine = 0): string | null {
	if (!needle) return null;
	const hits: number[] = [];
	let i = doc.indexOf(needle);
	while (i !== -1) {
		hits.push(i);
		i = doc.indexOf(needle, i + needle.length);
	}
	if (hits.length === 0) return null;
	const lineOf = (pos: number) => doc.slice(0, pos).split("\n").length - 1;
	const best = hits.reduce((a, b) => (Math.abs(lineOf(b) - nearLine) < Math.abs(lineOf(a) - nearLine) ? b : a));
	return doc.slice(0, best) + replacement + doc.slice(best + needle.length);
}

/** Append text at the end of a document, separated by a blank line. */
export function appendBlock(doc: string, text: string): string {
	if (!doc.trim()) return text + "\n";
	return doc.replace(/\s*$/, "") + "\n\n" + text + "\n";
}
