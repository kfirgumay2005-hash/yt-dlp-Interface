/**
 * Reads and writes C:\Windows\System32\drivers\etc\hosts (Windows only).
 *
 * Writing needs administrator rights, but Obsidian is never asked to run as admin. Instead:
 *   1. the current file is backed up to the backups folder (Settings → Folders) as hosts-YYYYMMDD-HHMMSS,
 *   2. the new content is written to a temp file,
 *   3. a UAC prompt starts an elevated PowerShell that copies the temp file over the hosts file
 *      and flushes the DNS cache. That elevated command contains only the two fixed file paths
 *      (as single-quoted literals, base64-encoded) — host names and other text never appear in any
 *      command line; they only travel inside the temp file,
 *   4. the result is verified by reading the hosts file again (a security tool may revert it).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { backupName, backupsToPrune, DEFAULT_WINDOWS_HOSTS, icsBackupName, icsSummary, isBlocked, parseHosts, serializeHosts, YOUTUBE_KNOWN_HOSTS, type HostsFile } from "../core/hosts.ts";
import { log } from "../core/log.ts";
import { run } from "../process/run.ts";

export class UacDeclinedError extends Error {
	constructor() {
		super("The administrator prompt was declined, so the hosts file was not changed.");
		this.name = "UacDeclinedError";
	}
}

export class VerifyFailedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "VerifyFailedError";
	}
}

export interface HostsSnapshot {
	file: HostsFile;
	text: string;
	exists: boolean;
	encoding: "utf8" | "latin1";
}

export interface BackupInfo {
	name: string;
	path: string;
	date: Date;
	size: number;
}

/** PowerShell single-quoted literal. */
function psLiteral(s: string): string {
	return `'${s.replace(/'/g, "''")}'`;
}

/** The elevated script: copy + flush DNS. Only the two fixed paths are inserted. */
export function elevatedScript(src: string, dst: string): string {
	return [
		"$ErrorActionPreference = 'Stop'",
		"$ProgressPreference = 'SilentlyContinue'",
		`$src = ${psLiteral(src)}`,
		`$dst = ${psLiteral(dst)}`,
		"try {",
		"  if (Test-Path -LiteralPath $dst) { (Get-Item -LiteralPath $dst -Force).IsReadOnly = $false }",
		"  Copy-Item -LiteralPath $src -Destination $dst -Force",
		"  & (Join-Path $env:SystemRoot 'System32\\ipconfig.exe') /flushdns | Out-Null",
		"  exit 0",
		"} catch { exit 2 }",
	].join("\r\n");
}

/** The elevated flush-only script (a constant: no paths, no user text). */
export const FLUSH_SCRIPT = [
	"$ErrorActionPreference = 'Stop'",
	"try {",
	"  & (Join-Path $env:SystemRoot 'System32\\ipconfig.exe') /flushdns | Out-Null",
	"  exit $LASTEXITCODE",
	"} catch { exit 2 }",
].join("\r\n");

/** How the DNS cache was flushed. */
export type FlushResult = "flushed" | "flushed-as-admin";

/**
 * The non-elevated launcher (a constant): starts the elevated PowerShell with the encoded script
 * from an environment variable and reports 1223 when the UAC prompt is declined.
 */
export const LAUNCHER = [
	"$ErrorActionPreference = 'Stop'",
		"$ProgressPreference = 'SilentlyContinue'",
	"$ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
	"$argsLine = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ' + $env:YTDLP_HOSTS_SCRIPT",
	"try {",
	"  $p = Start-Process -FilePath $ps -ArgumentList $argsLine -Verb RunAs -Wait -PassThru -WindowStyle Hidden",
	"  exit $p.ExitCode",
	"} catch {",
	"  if ($_.Exception.NativeErrorCode -eq 1223 -or $_.Exception.Message -match 'cancel') { exit 1223 }",
	"  [Console]::Error.WriteLine($_.Exception.Message)",
	"  exit 3",
	"}",
].join("; ");

/** Windows' second hosts file, written by Internet Connection Sharing (and by some blockers). */
export interface IcsSnapshot {
	exists: boolean;
	size: number;
	/** Active entries. */
	entries: number;
	/** YouTube host names it blocks. */
	youtubeBlocked: string[];
}

export interface HostsServiceOptions {
	getBackupDir: () => string;
	/** Folder for the temporary copy handed to the elevated process. */
	getTempDir: () => string;
	getKeep: () => number;
}

export class HostsService {
	readonly hostsPath: string;
	readonly icsPath: string;
	private listeners = new Set<() => void>();
	private writing: Promise<unknown> = Promise.resolve();
	private opts: HostsServiceOptions;
	snapshot: HostsSnapshot | null = null;
	ics: IcsSnapshot | null = null;

	constructor(opts: HostsServiceOptions) {
		const root = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows";
		this.hostsPath = path.join(root, "System32", "drivers", "etc", "hosts");
		this.icsPath = path.join(root, "System32", "drivers", "etc", "hosts.ics");
		this.opts = opts;
	}

	/** Settings → Folders → Hosts backups folder. */
	get backupDir(): string {
		return this.opts.getBackupDir();
	}

	private get ipconfig(): string {
		return path.join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32", "ipconfig.exe");
	}

	static supported(): boolean {
		return process.platform === "win32";
	}

	subscribe(l: () => void): () => void {
		this.listeners.add(l);
		return () => this.listeners.delete(l);
	}

	/** Tell listeners to repaint (e.g. after the plugin's own groups changed). */
	notify(): void {
		this.emit();
	}

	private emit(): void {
		for (const l of this.listeners) {
			try {
				l();
			} catch (e) {
				log.error("Hosts listener failed", e);
			}
		}
	}

	/** The text of hosts.ics ("" when it doesn't exist). */
	async readIcsText(): Promise<string> {
		try {
			const buf = await fs.promises.readFile(this.icsPath);
			const utf8 = buf.toString("utf8");
			return utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
		} catch {
			return "";
		}
	}

	/** Read hosts.ics (no admin rights needed). Doesn't throw. */
	private async readIcs(): Promise<IcsSnapshot> {
		try {
			const buf = await fs.promises.readFile(this.icsPath);
			const utf8 = buf.toString("utf8");
			const text = utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
			const s = icsSummary(text, YOUTUBE_KNOWN_HOSTS);
			this.ics = { exists: true, size: buf.length, entries: s.entries, youtubeBlocked: s.blocked };
		} catch {
			this.ics = { exists: false, size: 0, entries: 0, youtubeBlocked: [] };
		}
		return this.ics;
	}

	async read(): Promise<HostsSnapshot> {
		await this.readIcs();
		let buf: Buffer;
		try {
			buf = await fs.promises.readFile(this.hostsPath);
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === "ENOENT") {
				this.snapshot = { file: parseHosts(""), text: "", exists: false, encoding: "utf8" };
				this.emit();
				return this.snapshot;
			}
			throw new Error(`Couldn't read the hosts file: ${(e as Error).message}`);
		}
		const utf8 = buf.toString("utf8");
		// Not valid UTF-8 (an ANSI file with accented characters): read it as Latin-1 so bytes survive.
		const encoding: "utf8" | "latin1" = utf8.includes("\uFFFD") ? "latin1" : "utf8";
		const text = encoding === "utf8" ? utf8 : buf.toString("latin1");
		this.snapshot = { file: parseHosts(text), text, exists: true, encoding };
		this.emit();
		return this.snapshot;
	}

	isBlocked(host: string): boolean {
		return !!this.snapshot && isBlocked(this.snapshot.file, host);
	}

	/** Change the file with `mutate` (applied to a fresh read). Serialized: one write at a time. */
	apply(mutate: (f: HostsFile) => HostsFile, label: string): Promise<boolean> {
		const p = this.writing.then(async () => {
			const snap = await this.read();
			const base = snap.exists ? snap.file : parseHosts(DEFAULT_WINDOWS_HOSTS);
			const next = mutate(base);
			const text = serializeHosts(next);
			if (snap.exists && text === snap.text) return false;
			await this.writeText(text, label, snap);
			return true;
		});
		this.writing = p.catch(() => {});
		return p;
	}

	/** Replace the whole file (raw editor, restore). */
	replaceAll(text: string, label: string): Promise<boolean> {
		const p = this.writing.then(async () => {
			const snap = await this.read();
			if (snap.exists && text === snap.text) return false;
			await this.writeText(text, label, snap);
			return true;
		});
		this.writing = p.catch(() => {});
		return p;
	}

	private async writeText(text: string, label: string, snap: HostsSnapshot): Promise<void> {
		if (snap.exists) await this.backup(snap.text, snap.encoding);
		const encoding = snap.exists ? snap.encoding : "utf8";
		// New files: CRLF, no BOM ("All files" type, named exactly "hosts").
		const out = snap.exists ? text : text.replace(/\r?\n/g, "\r\n");
		log.info(`Updating the hosts file: ${label}`);
		await this.copyElevated(Buffer.from(out, encoding), this.hostsPath, "The hosts file");
		await this.verify(out, encoding);
	}

	/**
	 * Write `content` to a temp file and copy it over `dst` from an elevated PowerShell (one UAC
	 * prompt), which also flushes the DNS cache. Throws UacDeclinedError when the prompt is declined.
	 */
	private async copyElevated(content: Buffer, dst: string, what: string): Promise<void> {
		const dir = this.opts.getTempDir();
		await fs.promises.mkdir(dir, { recursive: true });
		const tmp = path.join(dir, `hosts-${Date.now()}.tmp`);
		await fs.promises.writeFile(tmp, content);
		try {
			const r = await this.runElevated(elevatedScript(tmp, dst));
			if (r.code !== 0) throw new Error(`${what} couldn't be written (code ${r.code}). ${r.detail}`.trim());
		} finally {
			await fs.promises.rm(tmp, { force: true }).catch(() => {});
		}
	}

	/** Run a script in an elevated PowerShell through the constant launcher. */
	private async runElevated(script: string): Promise<{ code: number | null; detail: string }> {
		const encoded = Buffer.from(script, "utf16le").toString("base64");
		const r = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", LAUNCHER], {
			env: { ...process.env, YTDLP_HOSTS_SCRIPT: encoded },
			timeoutMs: 5 * 60_000,
		});
		if (r.code === 1223) throw new UacDeclinedError();
		if (r.code !== 0) log.error("Elevated command failed", `exit ${r.code}\n${r.stderr}`);
		return { code: r.code, detail: r.stderr.trim().split(/\r?\n/).pop() ?? "" };
	}

	/** Re-read and compare; a security tool may revert or lock the file shortly after. */
	private async verify(expected: string, encoding: "utf8" | "latin1"): Promise<void> {
		for (const delay of [0, 2000]) {
			if (delay) await new Promise((r) => window.setTimeout(r, delay));
			let now: string;
			try {
				now = (await fs.promises.readFile(this.hostsPath)).toString(encoding);
			} catch (e) {
				throw new VerifyFailedError(`The hosts file can't be read after the change (${(e as Error).message}). A security program may be locking it.`);
			}
			if (now !== expected) {
				await this.read();
				throw new VerifyFailedError(
					"The hosts file was changed back right after saving. Windows Defender (or another security program) probably blocked or reverted it. Open Windows Security → Virus & threat protection → Protection history, allow the change, and try again.",
				);
			}
		}
		await this.read();
	}

	async backup(text: string, encoding: "utf8" | "latin1"): Promise<string> {
		await fs.promises.mkdir(this.backupDir, { recursive: true });
		let name = backupName();
		let n = 1;
		while (fs.existsSync(path.join(this.backupDir, name))) name = `${backupName()}-${n++}`;
		const p = path.join(this.backupDir, name);
		await fs.promises.writeFile(p, Buffer.from(text, encoding));
		const names = await fs.promises.readdir(this.backupDir);
		for (const old of backupsToPrune(names, this.opts.getKeep())) await fs.promises.rm(path.join(this.backupDir, old), { force: true });
		return p;
	}

	async listBackups(): Promise<BackupInfo[]> {
		const names = await fs.promises.readdir(this.backupDir).catch(() => [] as string[]);
		const out: BackupInfo[] = [];
		for (const name of names) {
			const m = name.match(/^hosts-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
			if (!m) continue;
			const p = path.join(this.backupDir, name);
			const st = await fs.promises.stat(p).catch(() => null);
			if (!st) continue;
			out.push({ name, path: p, size: st.size, date: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) });
		}
		return out.sort((a, b) => b.date.getTime() - a.date.getTime());
	}

	async restore(backup: BackupInfo): Promise<boolean> {
		const buf = await fs.promises.readFile(backup.path);
		const utf8 = buf.toString("utf8");
		const text = utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
		return this.replaceAll(text, `restore ${backup.name}`);
	}

	/**
	 * Flush the DNS cache without changing the file. Tries without admin rights first; on PCs where
	 * Windows answers "The requested operation requires elevation", asks for admin rights (UAC).
	 */
	async flushDns(): Promise<FlushResult> {
		const r = await run(this.ipconfig, ["/flushdns"], { timeoutMs: 30_000 });
		if (r.code === 0) return "flushed";
		log.info("ipconfig /flushdns without admin rights failed; asking for them", `${r.code} ${r.stdout.trim()} ${r.stderr.trim()} ${r.spawnError?.message ?? ""}`);
		const e = await this.runElevated(FLUSH_SCRIPT);
		if (e.code !== 0) throw new Error(`Windows couldn't flush the DNS cache (code ${e.code}). ${e.detail}`.trim());
		return "flushed-as-admin";
	}

	/**
	 * Empty Windows' hosts.ics (one UAC prompt), after copying it to the backups folder. hosts.ics is
	 * read like the hosts file, so entries there keep blocking sites after they're removed from hosts.
	 * Returns false when there was nothing to erase.
	 */
	resetIcs(): Promise<boolean> {
		const p = this.writing.then(async () => {
			const ics = await this.readIcs();
			if (!ics.exists || ics.size === 0) {
				this.emit();
				return false;
			}
			const buf = await fs.promises.readFile(this.icsPath);
			await fs.promises.mkdir(this.backupDir, { recursive: true });
			await fs.promises.writeFile(path.join(this.backupDir, icsBackupName()), buf);
			log.info("Erasing hosts.ics");
			await this.copyElevated(Buffer.alloc(0), this.icsPath, "hosts.ics");
			const after = await this.readIcs();
			this.emit();
			if (after.size !== 0) throw new VerifyFailedError("hosts.ics still has content after erasing it. A security program may have restored it.");
			return true;
		});
		this.writing = p.catch(() => {});
		return p;
	}
}
