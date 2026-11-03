/**
 * Split a "raw arguments" field (custom presets, extra arguments) into an argument array, the way
 * a user would type it in a terminal: spaces separate, "double" and 'single' quotes group,
 * backslash escapes the next character outside single quotes (except before a normal character on
 * Windows paths: `C:\path` keeps its backslash). Nothing is ever passed to a shell. Pure.
 */

export function splitArgs(input: string): string[] {
	const out: string[] = [];
	let cur = "";
	let has = false;
	let quote: '"' | "'" | null = null;
	for (let i = 0; i < input.length; i++) {
		const c = input[i];
		if (quote === "'") {
			if (c === "'") quote = null;
			else cur += c;
			continue;
		}
		if (quote === '"') {
			if (c === '"') quote = null;
			else if (c === "\\" && (input[i + 1] === '"' || input[i + 1] === "\\")) {
				cur += input[++i];
			} else cur += c;
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			has = true;
			continue;
		}
		if (c === "\\" && (input[i + 1] === '"' || input[i + 1] === "'" || input[i + 1] === " ")) {
			cur += input[++i];
			has = true;
			continue;
		}
		if (/\s/.test(c)) {
			if (has || cur) out.push(cur);
			cur = "";
			has = false;
			continue;
		}
		cur += c;
		has = true;
	}
	if (quote) throw new Error(`Unclosed ${quote === '"' ? "double" : "single"} quote`);
	if (has || cur) out.push(cur);
	return out;
}

/** Quote an argument for display only (logs, "copy command"). Never executed. */
export function displayArg(a: string): string {
	if (a === "") return '""';
	return /[\s"'&|<>^%$`;()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a;
}

export function displayCommand(exe: string, args: readonly string[]): string {
	return [exe, ...args].map(displayArg).join(" ");
}

/** Options that would break the plugin's own handling of the process; refused in raw fields. */
const FORBIDDEN = new Set(["--exec", "--exec-before-download", "--batch-file", "-a", "--load-info-json", "--config-locations", "--update", "-U", "--update-to"]);

export function forbiddenArgs(args: readonly string[]): string[] {
	return args.filter((a) => FORBIDDEN.has(a.split("=")[0]));
}
