/**
 * Small GitHub REST client for "latest release" lookups, via Obsidian's requestUrl.
 * Respects the API rate limit (remembers when it resets) and reports offline clearly.
 */

import { requestUrl } from "obsidian";
import { parseRateLimit, type GhRelease } from "../core/github.ts";
import { log } from "../core/log.ts";

export class GitHubError extends Error {
	kind: "rate-limited" | "offline" | "not-found" | "http";
	constructor(kind: GitHubError["kind"], message: string) {
		super(message);
		this.name = "GitHubError";
		this.kind = kind;
	}
}

export interface RateLimitStore {
	get(): number;
	set(until: number): void;
}

export class GitHubApi {
	private store: RateLimitStore;
	/** Short in-memory cache so one install/check doesn't hit the API twice. */
	private cache = new Map<string, { at: number; release: GhRelease }>();

	constructor(store: RateLimitStore) {
		this.store = store;
	}

	async latestRelease(repo: string, maxAgeMs = 60_000): Promise<GhRelease> {
		const cached = this.cache.get(repo);
		if (cached && Date.now() - cached.at < maxAgeMs) return cached.release;

		const until = this.store.get();
		if (until > Date.now()) {
			const mins = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
			throw new GitHubError("rate-limited", `GitHub's limit for update checks was reached. Try again in about ${mins} minute${mins === 1 ? "" : "s"}.`);
		}
		let res;
		try {
			res = await requestUrl({
				url: `https://api.github.com/repos/${repo}/releases/latest`,
				method: "GET",
				headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
				throw: false,
			});
		} catch (e) {
			log.debug(`GitHub request failed for ${repo}`, e);
			throw new GitHubError("offline", "Couldn't reach GitHub. Check your internet connection (or proxy) and try again.");
		}
		const rl = parseRateLimit(res.headers);
		if (res.status === 200) {
			const release = res.json as GhRelease;
			if (!release || !Array.isArray(release.assets)) throw new GitHubError("http", `Unexpected answer from GitHub for ${repo}.`);
			this.cache.set(repo, { at: Date.now(), release });
			return release;
		}
		if ((res.status === 403 || res.status === 429) && (rl.remaining === 0 || res.status === 429)) {
			const reset = rl.resetAt ?? Date.now() + 60 * 60_000;
			this.store.set(reset);
			throw new GitHubError("rate-limited", "GitHub's limit for update checks was reached. The plugin will try again later.");
		}
		if (res.status === 404) throw new GitHubError("not-found", `No release found for ${repo}.`);
		throw new GitHubError("http", `GitHub answered with HTTP ${res.status} for ${repo}.`);
	}
}
