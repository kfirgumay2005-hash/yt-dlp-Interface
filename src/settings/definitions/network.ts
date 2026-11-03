import { splitArgs, forbiddenArgs } from "../../core/shellwords.ts";
import { pickFile } from "../../ui/system.ts";
import { dropdown, number, text, textArea, toggle } from "../controls.ts";
import { defineSettings, type SettingDef } from "../registry.ts";

export function validateProxy(v: string): string | null {
	const s = v.trim();
	if (!s) return null;
	if (!/^(https?|socks4a?|socks5h?):\/\/[^\s]+$/i.test(s)) return "Use a URL like http://host:8080 or socks5://127.0.0.1:1080.";
	return null;
}

export function validateRate(v: string): string | null {
	const s = v.trim();
	if (!s) return null;
	return /^\d+(?:\.\d+)?[KMG]?$/i.test(s) ? null : "Use a number of bytes per second with an optional K, M or G, e.g. 2M.";
}

export function validateExtraArgs(v: string): string | null {
	try {
		const bad = forbiddenArgs(splitArgs(v));
		return bad.length ? `Not allowed here: ${bad.join(", ")}` : null;
	} catch (e) {
		return (e as Error).message;
	}
}

export const networkSettings: SettingDef[] = [
	text("proxy", {
		category: "network",
		name: "Proxy",
		desc: "Send downloads through a proxy (yt-dlp --proxy). Example: http://proxy.example.com:8080 or socks5://127.0.0.1:1080. Tool installs use it too (HTTP proxies only). Leave empty for a direct connection.",
		keywords: ["proxy", "http", "socks", "vpn", "network", "firewall"],
		placeholder: "http://host:port",
		monospace: true,
		validate: validateProxy,
	}),
	text("rateLimit", {
		category: "network",
		name: "Speed limit",
		desc: "Maximum download speed per download (yt-dlp -r), e.g. 2M for 2 MB/s. Empty = no limit.",
		keywords: ["rate", "limit", "bandwidth", "throttle", "speed", "slow"],
		placeholder: "e.g. 2M",
		validate: validateRate,
	}),
	number("retries", {
		category: "network",
		name: "Retries",
		desc: "How often yt-dlp retries a failed download or fragment before giving up.",
		keywords: ["retry", "retries", "attempts", "unstable", "connection"],
		min: 0,
		max: 100,
	}),
	dropdown("cookiesMode", {
		category: "network",
		name: "Cookies",
		desc: "Some videos need you to be signed in (age-restricted, members-only, private). yt-dlp can read the cookies of a browser where you're signed in, or a cookies.txt file. Off by default: cookies give yt-dlp access to your account on that site, so only use this if you need it.",
		keywords: ["cookies", "login", "sign in", "account", "age", "members", "browser", "private"],
		options: [
			["off", "Off"],
			["browser", "From a browser"],
			["file", "From a cookies.txt file"],
		],
		refreshOnChange: true,
	}),
	dropdown("cookiesBrowser", {
		category: "network",
		name: "Browser for cookies",
		desc: "Used when Cookies is “From a browser”. Chrome and Edge may need to be closed while yt-dlp reads them.",
		keywords: ["chrome", "edge", "firefox", "brave", "opera", "safari", "vivaldi", "chromium", "browser"],
		options: [
			["chrome", "Chrome"],
			["edge", "Edge"],
			["firefox", "Firefox"],
			["brave", "Brave"],
			["opera", "Opera"],
			["vivaldi", "Vivaldi"],
			["chromium", "Chromium"],
			["safari", "Safari"],
			["whale", "Whale"],
		],
	}),
	text("cookiesProfile", {
		category: "network",
		name: "Browser profile",
		desc: "Optional: the browser profile name or folder, if you use more than one (e.g. “Profile 1”).",
		keywords: ["profile", "browser", "cookies"],
	}),
	...defineSettings([
		{
			id: "cookiesFile",
			category: "network",
			name: "Cookies file",
			desc: "Used when Cookies is “From a cookies.txt file” (Netscape format, exported with a browser extension).",
			keys: ["cookiesFile"],
			keywords: ["cookies.txt", "netscape", "file", "cookies"],
			render: ({ plugin, setting }) => {
				let input: HTMLInputElement | null = null;
				setting.addText((t) => {
					input = t.inputEl;
					t.inputEl.addClass("ytdlp-mono");
					t.setPlaceholder("C:\\path\\to\\cookies.txt")
						.setValue(plugin.settings.cookiesFile)
						.onChange(async (v) => {
							plugin.settings.cookiesFile = v.trim();
							await plugin.saveSettings();
						});
				});
				setting.addButton((b) =>
					b.setButtonText("Browse…").onClick(async () => {
						const p = await pickFile({ title: "Choose cookies.txt", filters: [{ name: "Cookies", extensions: ["txt"] }] });
						if (!p) return;
						plugin.settings.cookiesFile = p;
						if (input) input.value = p;
						await plugin.saveSettings();
					}),
				);
			},
		},
	]),
	toggle("corporateNetwork", {
		category: "network",
		name: "Corporate network",
		desc: "Use the operating system's certificate store (yt-dlp --compat-options no-certifi). Needed on networks that inspect HTTPS traffic, such as many work and school networks. Certificate checks always stay on.",
		keywords: ["certificate", "ssl", "tls", "certifi", "company", "work", "school", "CERTIFICATE_VERIFY_FAILED"],
	}),
	textArea("extraArgs", {
		category: "network",
		name: "Extra arguments",
		desc: "For power users: yt-dlp options added to every command, written like on a command line. Example: --sleep-requests 1",
		keywords: ["arguments", "options", "flags", "advanced", "custom", "command line"],
		placeholder: "--sleep-requests 1",
		rows: 2,
	}),
];

// Validate the extra arguments field inline.
const extra = networkSettings.find((d) => d.id === "extraArgs")!;
const baseRender = extra.render;
extra.render = (ctx) => {
	baseRender(ctx);
	const err = ctx.containerEl.createDiv({ cls: "ytdlp-setting-error" });
	const paint = () => err.setText(validateExtraArgs(ctx.plugin.settings.extraArgs) ?? "");
	paint();
	ctx.setting.controlEl.querySelector("textarea")?.addEventListener("input", () => window.setTimeout(paint, 450));
};
