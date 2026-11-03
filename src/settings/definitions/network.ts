import { text } from "../controls.ts";
import type { SettingDef } from "../registry.ts";

export function validateProxy(v: string): string | null {
	const s = v.trim();
	if (!s) return null;
	if (!/^(https?|socks4a?|socks5h?):\/\/[^\s]+$/i.test(s)) return "Use a URL like http://host:8080 or socks5://127.0.0.1:1080.";
	return null;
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
];
