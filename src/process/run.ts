/**
 * The only place executables are started. Never uses a shell: the executable and its
 * arguments are passed as an array, so URLs, file names and host names are never parsed
 * by a command interpreter. Cancelling kills the whole process tree.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

export interface RunOptions {
	cwd?: string;
	env?: NodeJS.ProcessEnv;
	/** Kill the process (tree) after this many milliseconds. */
	timeoutMs?: number;
	/** Called for each complete stdout line (split on \n or \r), without the line ending. */
	onStdoutLine?: (line: string) => void;
	onStderrLine?: (line: string) => void;
	/** Aborting kills the process tree. */
	signal?: AbortSignal;
	/** Cap on captured stdout/stderr (characters each). Lines are still delivered to the callbacks. */
	maxCapture?: number;
}

export interface RunResult {
	/** Exit code, or null when killed by a signal / never started. */
	code: number | null;
	stdout: string;
	stderr: string;
	timedOut: boolean;
	cancelled: boolean;
	/** Set when the process couldn't be started (e.g. ENOENT: file not found). */
	spawnError?: NodeJS.ErrnoException;
}

export interface RunningProcess {
	readonly pid: number | undefined;
	readonly done: Promise<RunResult>;
	cancel(): Promise<void>;
}

/** Environment for Python-based tools so non-ASCII titles and paths survive on Windows. */
export function utf8Env(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	return { ...base, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
}

class LineSplitter {
	private decoder = new StringDecoder("utf8");
	private buf = "";
	private onLine: ((line: string) => void) | undefined;
	constructor(onLine: ((line: string) => void) | undefined) {
		this.onLine = onLine;
	}
	push(chunk: Buffer): string {
		const text = this.decoder.write(chunk);
		if (this.onLine) this.split(text);
		return text;
	}
	end(): string {
		const text = this.decoder.end();
		if (this.onLine) {
			this.split(text);
			if (this.buf.length > 0) this.onLine(this.buf);
			this.buf = "";
		}
		return text;
	}
	private split(text: string): void {
		this.buf += text;
		const parts = this.buf.split(/\r\n|\n|\r/);
		this.buf = parts.pop() ?? "";
		for (const p of parts) this.onLine!(p);
	}
}

export function startProcess(exe: string, args: readonly string[], opts: RunOptions = {}): RunningProcess {
	const maxCapture = opts.maxCapture ?? 4 * 1024 * 1024;
	let stdout = "";
	let stderr = "";
	let timedOut = false;
	let cancelled = false;
	let child: ChildProcess;
	let spawnError: NodeJS.ErrnoException | undefined;

	try {
		child = spawn(exe, [...args], {
			cwd: opts.cwd,
			env: opts.env ?? process.env,
			shell: false,
			windowsHide: true,
			// On POSIX, a new process group lets us kill the whole tree with kill(-pid).
			detached: process.platform !== "win32",
			stdio: ["ignore", "pipe", "pipe"],
		});
	} catch (e) {
		const err = e as NodeJS.ErrnoException;
		const done = Promise.resolve<RunResult>({ code: null, stdout: "", stderr: "", timedOut: false, cancelled: false, spawnError: err });
		return { pid: undefined, done, cancel: async () => {} };
	}

	const outSplit = new LineSplitter(opts.onStdoutLine);
	const errSplit = new LineSplitter(opts.onStderrLine);
	const cap = (acc: string, add: string) => (acc.length >= maxCapture ? acc : (acc + add).slice(0, maxCapture));

	child.stdout?.on("data", (c: Buffer) => {
		stdout = cap(stdout, outSplit.push(c));
	});
	child.stderr?.on("data", (c: Buffer) => {
		stderr = cap(stderr, errSplit.push(c));
	});

	let killing: Promise<void> | null = null;
	const kill = (): Promise<void> => {
		if (!killing) killing = killTree(child);
		return killing;
	};

	let timer: ReturnType<typeof setTimeout> | undefined;
	if (opts.timeoutMs && opts.timeoutMs > 0) {
		timer = setTimeout(() => {
			timedOut = true;
			void kill();
		}, opts.timeoutMs);
	}

	const onAbort = () => {
		cancelled = true;
		void kill();
	};
	if (opts.signal) {
		if (opts.signal.aborted) onAbort();
		else opts.signal.addEventListener("abort", onAbort, { once: true });
	}

	const done = new Promise<RunResult>((resolve) => {
		let settled = false;
		const finish = (code: number | null) => {
			if (settled) return;
			settled = true;
			if (timer) clearTimeout(timer);
			opts.signal?.removeEventListener("abort", onAbort);
			stdout = cap(stdout, outSplit.end());
			stderr = cap(stderr, errSplit.end());
			resolve({ code, stdout, stderr, timedOut, cancelled, spawnError });
		};
		child.on("error", (err: NodeJS.ErrnoException) => {
			spawnError = err;
			finish(null);
		});
		child.on("close", (code) => finish(code));
	});

	return {
		get pid() {
			return child.pid;
		},
		done,
		cancel: async () => {
			cancelled = true;
			await kill();
		},
	};
}

/** Run to completion and collect output. */
export function run(exe: string, args: readonly string[], opts: RunOptions = {}): Promise<RunResult> {
	return startProcess(exe, args, opts).done;
}

/**
 * Kill a process and everything it started. On Windows yt-dlp.exe spawns ffmpeg and others,
 * so we use `taskkill /PID <pid> /T /F`. On POSIX we signal the process group.
 */
export async function killTree(child: ChildProcess): Promise<void> {
	const pid = child.pid;
	if (pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	if (process.platform === "win32") {
		await new Promise<void>((resolve) => {
			const tk = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { shell: false, windowsHide: true, stdio: "ignore" });
			tk.on("error", () => {
				try {
					child.kill();
				} catch {
					/* already gone */
				}
				resolve();
			});
			tk.on("close", () => resolve());
		});
		return;
	}
	try {
		process.kill(-pid, "SIGTERM");
	} catch {
		try {
			child.kill("SIGTERM");
		} catch {
			/* already gone */
		}
	}
	// Escalate if it is still alive shortly after.
	await new Promise((r) => setTimeout(r, 1500));
	if (child.exitCode === null && child.signalCode === null) {
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			try {
				child.kill("SIGKILL");
			} catch {
				/* already gone */
			}
		}
	}
}

/** A short human-readable reason for a failed run. */
export function describeFailure(exe: string, r: RunResult): string {
	if (r.spawnError) {
		if (r.spawnError.code === "ENOENT") return `Not found: ${exe}`;
		if (r.spawnError.code === "EACCES") return `Not executable (permission denied): ${exe}`;
		return `Couldn't start ${exe}: ${r.spawnError.message}`;
	}
	if (r.timedOut) return "Timed out";
	if (r.cancelled) return "Cancelled";
	const tail = (r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join("\n");
	return `Exited with code ${r.code}${tail ? `: ${tail}` : ""}`;
}
