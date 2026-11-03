/**
 * Session-only diagnostic log. Pure: no Obsidian imports.
 * Entries are capped (ring buffer). `debug` entries are kept only when debug logging is on.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
	time: number;
	level: LogLevel;
	message: string;
	/** Optional extra detail, e.g. an argument list or stderr excerpt. */
	detail?: string;
}

export type LogListener = (entry: LogEntry | null) => void;

export class Logger {
	private entries: LogEntry[] = [];
	private listeners = new Set<LogListener>();
	debugEnabled = false;
	private readonly cap: number;

	constructor(cap = 2000) {
		this.cap = cap;
	}

	getEntries(): readonly LogEntry[] {
		return this.entries;
	}

	clear(): void {
		this.entries = [];
		this.emit(null);
	}

	/** Subscribe to new entries. `null` means the log was cleared. Returns an unsubscribe function. */
	subscribe(listener: LogListener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	debug(message: string, detail?: unknown): void {
		if (!this.debugEnabled) return;
		this.add("debug", message, detail);
	}

	info(message: string, detail?: unknown): void {
		this.add("info", message, detail);
	}

	warn(message: string, detail?: unknown): void {
		this.add("warn", message, detail);
	}

	error(message: string, detail?: unknown): void {
		this.add("error", message, detail);
	}

	private add(level: LogLevel, message: string, detail?: unknown): void {
		const entry: LogEntry = { time: Date.now(), level, message };
		if (detail !== undefined) entry.detail = formatDetail(detail);
		this.entries.push(entry);
		if (this.entries.length > this.cap) this.entries.splice(0, this.entries.length - this.cap);
		if (level === "error") console.error(`[yt-dlp interface] ${message}`, entry.detail ?? "");
		else if (level === "debug") console.debug(`[yt-dlp interface] ${message}`, entry.detail ?? "");
		this.emit(entry);
	}

	private emit(entry: LogEntry | null): void {
		for (const l of this.listeners) {
			try {
				l(entry);
			} catch {
				// A broken listener must never break logging.
			}
		}
	}
}

export function formatDetail(detail: unknown): string {
	if (typeof detail === "string") return detail;
	if (detail instanceof Error) return detail.stack ?? detail.message;
	try {
		return JSON.stringify(detail, null, 2);
	} catch {
		return String(detail);
	}
}

export function formatLogEntry(e: LogEntry): string {
	const d = new Date(e.time);
	const pad = (n: number, w = 2) => String(n).padStart(w, "0");
	const ts = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
	const head = `${ts} ${e.level.toUpperCase().padEnd(5)} ${e.message}`;
	return e.detail ? `${head}\n${e.detail}` : head;
}

/** The plugin-wide logger instance. */
export const log = new Logger();
