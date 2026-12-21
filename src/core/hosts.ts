/**
 * The Windows hosts file as a line model. Parsing keeps every line's original text, so a file
 * that isn't changed serializes back byte-identical (line endings, BOM, final newline included).
 * Only lines the user changes are rebuilt. `#127.0.0.1 www.youtube.com` is a *disabled entry*,
 * not a plain comment. Pure.
 */

export interface HostsEntry {
	kind: "entry";
	enabled: boolean;
	ip: string;
	hosts: string[];
	/** Trailing "# comment" (with its leading whitespace), if any. */
	comment: string;
	/** The line exactly as it was read (undefined for new/changed lines). */
	raw?: string;
	/** Examples in Microsoft's header and localhost lines: shown, never changed by the plugin. */
	protected: boolean;
}

export interface HostsOther {
	kind: "other";
	raw: string;
}

export type HostsLine = HostsEntry | HostsOther;

export interface HostsFile {
	lines: HostsLine[];
	eol: "\r\n" | "\n";
	bom: boolean;
	/** The text ended with a line break. */
	finalNewline: boolean;
}

export const BLOCK_IPS = ["127.0.0.1", "0.0.0.0", "::1", "::"];

const PROTECTED_HOSTS = new Set(["localhost", "rhino.acme.com", "x.acme.com", "localhost.localdomain", "ip6-localhost", "ip6-loopback"]);

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIp(s: string): boolean {
	if (IPV4.test(s)) return true;
	// IPv6 (compressed forms, optional zone id).
	if (!/^[0-9a-f:.%a-z]+$/i.test(s) || !s.includes(":")) return false;
	const [addr] = s.split("%");
	if (addr.split("::").length > 2) return false;
	const groups = addr.split(":");
	if (groups.length > 8) return false;
	return groups.every((g, i) => g === "" || /^[0-9a-f]{1,4}$/i.test(g) || (i === groups.length - 1 && IPV4.test(g)));
}

export function isHostName(s: string): boolean {
	if (!s || s.length > 253 || isIp(s)) return false;
	const labels = s.replace(/\.$/, "").split(".");
	return labels.every((l) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/i.test(l));
}

/** Parse one line into an entry (enabled or commented out), or null for anything else. */
export function parseEntryLine(line: string): Omit<HostsEntry, "protected"> | null {
	const m = line.match(/^(\s*)(#\s*)?(\S+)((?:[ \t]+[^\s#]+)+)([ \t]*#.*)?[ \t]*$/);
	if (!m) return null;
	const ip = m[3];
	if (!isIp(ip)) return null;
	const hosts = m[4].trim().split(/\s+/);
	if (hosts.length === 0 || !hosts.every(isHostName)) return null;
	return { kind: "entry", enabled: !m[2], ip, hosts: hosts.map((h) => h.toLowerCase()), comment: m[5] ?? "", raw: line };
}

export function parseHosts(text: string): HostsFile {
	const bom = text.startsWith("﻿");
	const body = bom ? text.slice(1) : text;
	const eol: "\r\n" | "\n" = /\r\n/.test(body) || !body.includes("\n") ? "\r\n" : "\n";
	const finalNewline = /\r?\n$/.test(body);
	const parts = body.length === 0 ? [] : body.split(/\r?\n/);
	if (finalNewline) parts.pop();
	let headerDone = false;
	const lines: HostsLine[] = parts.map((raw) => {
		const e = parseEntryLine(raw);
		if (!e) {
			if (raw.trim() && !raw.trim().startsWith("#")) headerDone = true;
			return { kind: "other", raw };
		}
		const prot = e.hosts.some((h) => PROTECTED_HOSTS.has(h)) || (!headerDone && !e.enabled && /acme\.com/.test(raw));
		if (e.enabled) headerDone = true;
		return { ...e, protected: prot };
	});
	return { lines, eol, bom, finalNewline };
}

function entryText(e: HostsEntry): string {
	return `${e.enabled ? "" : "#"}${e.ip} ${e.hosts.join(" ")}${e.comment}`;
}

export function serializeHosts(f: HostsFile): string {
	const text = f.lines.map((l) => (l.kind === "other" ? l.raw : (l.raw ?? entryText(l)))).join(f.eol);
	return `${f.bom ? "﻿" : ""}${text}${f.finalNewline && f.lines.length > 0 ? f.eol : ""}`;
}

/** A row for the manager UI: one host of one entry line. */
export interface HostRow {
	host: string;
	ip: string;
	enabled: boolean;
	protected: boolean;
	/** Index of the line in the file. */
	line: number;
}

export function hostRows(f: HostsFile): HostRow[] {
	const rows: HostRow[] = [];
	f.lines.forEach((l, i) => {
		if (l.kind !== "entry") return;
		for (const h of l.hosts) rows.push({ host: h, ip: l.ip, enabled: l.enabled, protected: l.protected, line: i });
	});
	return rows;
}

function clone(f: HostsFile): HostsFile {
	return { ...f, lines: f.lines.map((l) => ({ ...l, ...(l.kind === "entry" ? { hosts: [...l.hosts] } : {}) })) };
}

/** Turn every (non-protected) entry for `host` on or off. Multi-host lines are split as needed. */
export function setHostEnabled(f: HostsFile, host: string, enabled: boolean): HostsFile {
	const h = host.toLowerCase();
	const out = clone(f);
	for (let i = 0; i < out.lines.length; i++) {
		const l = out.lines[i];
		if (l.kind !== "entry" || l.protected || !l.hosts.includes(h) || l.enabled === enabled) continue;
		if (l.hosts.length === 1) {
			out.lines[i] = { ...l, enabled, raw: undefined };
		} else {
			// Split: keep the other hosts as they are, add a line for this one.
			out.lines[i] = { ...l, hosts: l.hosts.filter((x) => x !== h), raw: undefined };
			out.lines.splice(i + 1, 0, { kind: "entry", enabled, ip: l.ip, hosts: [h], comment: "", protected: false });
			i++;
		}
	}
	return out;
}

/** Remove `host` from every non-protected entry (deleting lines that become empty). */
export function removeHost(f: HostsFile, host: string): HostsFile {
	const h = host.toLowerCase();
	const out = clone(f);
	out.lines = out.lines.flatMap((l) => {
		if (l.kind !== "entry" || l.protected || !l.hosts.includes(h)) return [l];
		const rest = l.hosts.filter((x) => x !== h);
		return rest.length ? [{ ...l, hosts: rest, raw: undefined }] : [];
	});
	return out;
}

export function hasHost(f: HostsFile, host: string): boolean {
	return hostRows(f).some((r) => r.host === host.toLowerCase());
}

/** Add an entry at the end. If the host exists, it's enabled (and its IP updated) instead. */
export function addHost(f: HostsFile, host: string, ip = "127.0.0.1", enabled = true): HostsFile {
	const h = host.toLowerCase();
	if (hasHost(f, h)) {
		let out = setHostEnabled(f, h, enabled);
		out = {
			...out,
			lines: out.lines.map((l) => (l.kind === "entry" && !l.protected && l.hosts.length === 1 && l.hosts[0] === h && l.ip !== ip ? { ...l, ip, raw: undefined } : l)),
		};
		return out;
	}
	const out = clone(f);
	out.lines.push({ kind: "entry", enabled, ip, hosts: [h], comment: "", protected: false });
	if (out.lines.length > 0) out.finalNewline = true;
	return out;
}

/** Is `host` currently redirected to a blocking address by an enabled entry? */
export function isBlocked(f: HostsFile, host: string): boolean {
	const h = host.toLowerCase().replace(/\.$/, "");
	return f.lines.some((l) => l.kind === "entry" && l.enabled && !l.protected && l.hosts.includes(h) && BLOCK_IPS.includes(l.ip));
}

/**
 * Turn what the user typed or pasted into a host name: strips Markdown link syntax, scheme, path,
 * port, credentials and a trailing dot. "www." is kept as typed.
 */
export function normalizeHostInput(input: string): string {
	let s = input.trim();
	const md = s.match(/^\[([^\]]*)\]\(([^)\s]+)[^)]*\)$/);
	if (md) s = md[2] || md[1];
	s = s.replace(/^<|>$/g, "");
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
		try {
			s = new URL(s).hostname;
		} catch {
			s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
		}
	}
	s = s.replace(/^[^@/]*@/, "");
	s = s.split(/[/?#]/)[0];
	if (!s.startsWith("[")) s = s.replace(/:\d+$/, "");
	return s.replace(/\.$/, "").toLowerCase();
}

/** "www.youtube.com" <-> "youtube.com": the counterpart a user usually wants blocked too. */
export function wwwCounterpart(host: string): string | null {
	if (host.startsWith("www.")) return host.slice(4);
	if (host.split(".").length === 2) return `www.${host}`;
	return null;
}

/**
 * The addresses to add for what the user typed: with "add www." on, a host without "www." gets its
 * "www." twin too ("example.com" -> ["example.com", "www.example.com"]).
 */
export function withWww(host: string, addWww: boolean): string[] {
	if (!addWww || !host || host.startsWith("www.")) return [host];
	return [host, `www.${host}`];
}

/** A staged change to one host in the entries table: turn on/off, or delete. */
export type PendingChange = { kind: "enabled"; enabled: boolean } | { kind: "remove" };

/** Apply staged changes (the entries table's Apply button) in one go. */
export function applyPending(f: HostsFile, changes: ReadonlyMap<string, PendingChange>): HostsFile {
	let out = f;
	for (const [host, c] of changes) out = c.kind === "remove" ? removeHost(out, host) : setHostEnabled(out, host, c.enabled);
	return out;
}

/** Drop staged changes that the file already matches (e.g. after it was changed elsewhere). */
export function prunePending(f: HostsFile, changes: ReadonlyMap<string, PendingChange>): Map<string, PendingChange> {
	const rows = hostRows(f).filter((r) => !r.protected);
	const out = new Map<string, PendingChange>();
	for (const [host, c] of changes) {
		const mine = rows.filter((r) => r.host === host);
		if (mine.length === 0) continue;
		if (c.kind === "enabled" && mine.every((r) => r.enabled === c.enabled)) continue;
		out.set(host, c);
	}
	return out;
}

/** What `host` would be after its staged change (or as the file has it). Several rows: on only if all are. */
function effectiveEnabled(rows: readonly HostRow[], host: string, pending: ReadonlyMap<string, PendingChange>): boolean {
	const p = pending.get(host);
	if (p?.kind === "enabled") return p.enabled;
	return rows.filter((r) => r.host === host && !r.protected).every((r) => r.enabled);
}

/** The hosts the entries table's Select all acts on: changeable, not marked for deletion, once each. */
function selectableHosts(rows: readonly HostRow[], pending: ReadonlyMap<string, PendingChange>): string[] {
	return [...new Set(rows.filter((r) => !r.protected && pending.get(r.host)?.kind !== "remove").map((r) => r.host))];
}

/** True when every selectable host in `rows` is (or will be, once applied) turned on. */
export function allSelected(rows: readonly HostRow[], pending: ReadonlyMap<string, PendingChange>): boolean {
	const hosts = selectableHosts(rows, pending);
	return hosts.length > 0 && hosts.every((h) => effectiveEnabled(rows, h, pending));
}

/**
 * Select all / deselect all in the entries table: stage every selectable host in `rows` as on (or
 * off). Hosts the file already matches lose their staged change; deletions and other hosts are kept.
 */
export function stageAll(rows: readonly HostRow[], pending: ReadonlyMap<string, PendingChange>, enabled: boolean): Map<string, PendingChange> {
	const out = new Map(pending);
	for (const h of selectableHosts(rows, pending)) {
		if (rows.filter((r) => r.host === h && !r.protected).every((r) => r.enabled === enabled)) out.delete(h);
		else out.set(h, { kind: "enabled", enabled });
	}
	return out;
}

/** `list` with the item at `index` moved by `delta` places (clamped to the ends). A new array. */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
	const out = [...list];
	if (index < 0 || index >= out.length) return out;
	const to = Math.max(0, Math.min(out.length - 1, index + delta));
	const [item] = out.splice(index, 1);
	out.splice(to, 0, item);
	return out;
}

/** Every changeable host in the file, once each, in file order (for picking group members). */
export function fileHosts(f: HostsFile): string[] {
	return [...new Set(hostRows(f).filter((r) => !r.protected).map((r) => r.host))];
}

/** Add or remove `host` in a one-per-line list, keeping the other lines as they are. */
export function setLineInList(text: string, host: string, on: boolean): string {
	const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
	const has = (l: string) => normalizeHostInput(l) === host;
	const kept = on ? lines : lines.filter((l) => !has(l));
	if (on && !kept.some(has)) kept.push(host);
	return kept.join("\n");
}

export interface RawProblem {
	line: number;
	text: string;
	problem: string;
}

/** Validate a hand-edited hosts file: every non-comment line must be "IP host [host…] [# comment]". */
export function validateRaw(text: string): RawProblem[] {
	const out: RawProblem[] = [];
	text.split(/\r?\n/).forEach((raw, i) => {
		const t = raw.trim();
		if (!t || t.startsWith("#")) return;
		const noComment = t.replace(/\s+#.*$/, "");
		const [ip, ...hosts] = noComment.split(/\s+/);
		if (!isIp(ip)) out.push({ line: i + 1, text: raw, problem: `“${ip}” is not an IP address` });
		else if (hosts.length === 0) out.push({ line: i + 1, text: raw, problem: "no host name after the IP address" });
		else {
			const bad = hosts.filter((h) => !isHostName(h));
			if (bad.length) out.push({ line: i + 1, text: raw, problem: `not a valid host name: ${bad.join(", ")}` });
		}
	});
	return out;
}

/** Windows' default hosts file (Microsoft header + localhost lines), CRLF. */
export const DEFAULT_WINDOWS_HOSTS = [
	"# Copyright (c) 1993-2009 Microsoft Corp.",
	"#",
	"# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.",
	"#",
	"# This file contains the mappings of IP addresses to host names. Each",
	"# entry should be kept on an individual line. The IP address should",
	"# be placed in the first column followed by the corresponding host name.",
	"# The IP address and the host name should be separated by at least one",
	"# space.",
	"#",
	"# Additionally, comments (such as these) may be inserted on individual",
	"# lines or following the machine name denoted by a '#' symbol.",
	"#",
	"# For example:",
	"#",
	"#      102.54.94.97     rhino.acme.com          # source server",
	"#       38.25.63.10     x.acme.com              # x client host",
	"",
	"# localhost name resolution is handled within DNS itself.",
	"#\t127.0.0.1       localhost",
	"#\t::1             localhost",
	"",
].join("\r\n");

/** Addresses "Block YouTube" blocks by default. YouTube Music (music.youtube.com) is left open. */
export const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"];

/** Every YouTube address the plugin knows (used to spot leftover blocks, e.g. in hosts.ics). */
export const YOUTUBE_KNOWN_HOSTS = [...YOUTUBE_HOSTS, "music.youtube.com"];

/**
 * State of the YouTube block button for the given address list. "blocked": a main address
 * (youtube.com / www.youtube.com, or any listed address when neither is listed) is blocked;
 * "partial": only some other listed addresses are; "open": none.
 */
export function youtubeBlockState(f: HostsFile, hosts: readonly string[]): "blocked" | "partial" | "open" {
	const main = hosts.filter((h) => h === "youtube.com" || h === "www.youtube.com");
	if ((main.length ? main : hosts).some((h) => isBlocked(f, h))) return "blocked";
	return hosts.some((h) => isBlocked(f, h)) ? "partial" : "open";
}

/** Timestamped backup name: hosts-YYYYMMDD-HHMMSS */
export function backupName(d = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	return `hosts-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Which backups to delete to keep the newest `keep` (names sort chronologically). */
export function backupsToPrune(names: string[], keep: number): string[] {
	const sorted = names.filter((n) => /^hosts-\d{8}-\d{6}(?:-\d+)?$/.test(n)).sort();
	return sorted.slice(0, Math.max(0, sorted.length - keep));
}

/** What a second hosts-style file (Windows' hosts.ics) contains: entry count and which of `hosts` it blocks. */
export function icsSummary(text: string, hosts: readonly string[]): { entries: number; blocked: string[] } {
	const f = parseHosts(text);
	const entries = f.lines.filter((l) => l.kind === "entry" && l.enabled).length;
	return { entries, blocked: hosts.filter((h) => isBlocked(f, h)) };
}

/** Backup name for hosts.ics: "hosts.ics-YYYYMMDD-HHMMSS" (not mixed up with hosts backups). */
export function icsBackupName(d = new Date()): string {
	return backupName(d).replace(/^hosts-/, "hosts.ics-");
}
