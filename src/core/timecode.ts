/**
 * Time codes for clips: parse what people type ("8", "0:08", "00:00:08", "1:02.5", "1h2m3s") and
 * the start/end parameters in links (t=, start=, end=). Pure.
 */

/** Parse a time to seconds, or null when it isn't a time. */
export function parseTime(input: string): number | null {
	const s = input.trim().toLowerCase();
	if (!s) return null;
	if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
	const colon = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?(?:\.(\d+))?$/);
	if (colon) {
		const nums = [colon[1], colon[2], colon[3]].filter((x) => x !== undefined).map(Number);
		const frac = colon[4] ? Number(`0.${colon[4]}`) : 0;
		if (nums.slice(1).some((n) => n >= 60)) return null;
		const secs = nums.length === 3 ? nums[0] * 3600 + nums[1] * 60 + nums[2] : nums[0] * 60 + nums[1];
		return secs + frac;
	}
	const hms = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/);
	if (hms && (hms[1] || hms[2] || hms[3])) {
		return Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0);
	}
	return null;
}

/** 8 -> "00:00:08", 3723.5 -> "01:02:03.5" (yt-dlp --download-sections format). */
export function formatTime(seconds: number): string {
	const total = Math.max(0, seconds);
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const sRaw = total - h * 3600 - m * 60;
	const whole = Math.floor(sRaw);
	const frac = Math.round((sRaw - whole) * 1000) / 1000;
	const pad = (n: number) => String(n).padStart(2, "0");
	const fracStr = frac > 0 ? String(frac).slice(1) : "";
	return `${pad(h)}:${pad(m)}:${pad(whole)}${fracStr}`;
}

/** Short display form: 68 -> "1:08", 3723 -> "1:02:03". */
export function formatDuration(seconds: number | null | undefined): string {
	if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "";
	const t = Math.round(seconds);
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	const s = t % 60;
	const pad = (n: number) => String(n).padStart(2, "0");
	return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Start/end seconds from a link's t=, start=, end= (query or #fragment). */
export function timesFromUrl(url: string): { start: number | null; end: number | null } {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return { start: null, end: null };
	}
	const params = new URLSearchParams(u.search);
	if (u.hash.length > 1) for (const [k, v] of new URLSearchParams(u.hash.slice(1))) if (!params.has(k)) params.set(k, v);
	const read = (k: string) => {
		const v = params.get(k);
		return v === null ? null : parseTime(v.replace(/s$/, "s"));
	};
	return { start: read("t") ?? read("start"), end: read("end") };
}

/** Value for yt-dlp --download-sections: "*00:00:08-00:00:12", or "*00:00:08-inf" without an end. */
export function sectionArg(start: number, end: number | null): string {
	return `*${formatTime(start)}-${end === null ? "inf" : formatTime(end)}`;
}

/**
 * Read a start and an end typed by the user. Both empty = the whole file (null). An empty start is
 * the beginning, an empty end is the end of the file. `error` is a message for the user.
 */
export function parseRange(startText: string, endText: string): { range: { start: number; end: number | null } | null; error?: string } {
	const a = startText.trim();
	const b = endText.trim();
	if (!a && !b) return { range: null };
	const start = a ? parseTime(a) : 0;
	const end = b ? parseTime(b) : null;
	if (start === null || (b && end === null)) return { range: null, error: "Write times like 8, 0:08 or 00:00:08." };
	if (end !== null && end <= start) return { range: null, error: "The end time must be after the start time." };
	if (start === 0 && end === null) return { range: null };
	return { range: { start, end } };
}
