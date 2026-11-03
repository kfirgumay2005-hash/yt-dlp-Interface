import { test } from "node:test";
import assert from "node:assert/strict";
import {
	denoAssetName,
	extractSha256,
	ffmpegAssetName,
	looksLikeOutdatedExtractor,
	parseChecksumList,
	parseMinPython,
	parseRateLimit,
	planInstall,
	releaseNotesExcerpt,
	versionFromTag,
	ytDlpAssetName,
	type GhRelease,
} from "../src/core/github.ts";

const H1 = "a".repeat(64);
const H2 = "b".repeat(64);

function rel(tag: string, names: string[], digest?: string): GhRelease {
	return {
		tag_name: tag,
		html_url: `https://github.com/x/releases/${tag}`,
		published_at: "2026-10-26T22:25:26Z",
		assets: names.map((name) => ({
			name,
			browser_download_url: `https://example.invalid/${name}`,
			size: 100,
			updated_at: "2026-11-02T22:54:26Z",
			digest: digest ?? null,
		})),
	};
}

test("asset names per platform", () => {
	assert.equal(ytDlpAssetName("win32", "x64"), "yt-dlp.exe");
	assert.equal(ytDlpAssetName("win32", "arm64"), "yt-dlp_arm64.exe");
	assert.equal(ytDlpAssetName("darwin", "arm64"), "yt-dlp_macos");
	assert.equal(ytDlpAssetName("linux", "x64"), "yt-dlp_linux");
	assert.equal(ytDlpAssetName("linux", "arm64"), "yt-dlp_linux_aarch64");
	assert.equal(ffmpegAssetName("win32", "x64"), "ffmpeg-master-latest-win64-gpl.zip");
	assert.equal(ffmpegAssetName("linux", "x64"), "ffmpeg-master-latest-linux64-gpl.tar.xz");
	assert.equal(ffmpegAssetName("darwin", "arm64"), null);
	assert.equal(denoAssetName("win32", "x64"), "deno-x86_64-pc-windows-msvc.zip");
	assert.equal(denoAssetName("darwin", "arm64"), "deno-aarch64-apple-darwin.zip");
	assert.equal(denoAssetName("linux", "ia32"), null);
});

test("plan: yt-dlp uses SHA2-256SUMS, final name yt-dlp.exe", () => {
	const p = planInstall("yt-dlp", rel("2026.10.26", ["yt-dlp.exe", "yt-dlp_macos", "SHA2-256SUMS"]), "win32", "x64");
	assert.ok(typeof p !== "string");
	assert.equal(p.asset.name, "yt-dlp.exe");
	assert.deepEqual(p.checksum, { kind: "list", assetName: "SHA2-256SUMS" });
	assert.deepEqual(p.files, [{ entryBaseName: "yt-dlp.exe", finalName: "yt-dlp.exe" }]);
	assert.equal(p.version, "2026.10.26");
	const mac = planInstall("yt-dlp", rel("2026.10.26", ["yt-dlp_macos", "SHA2-256SUMS"]), "darwin", "arm64");
	assert.ok(typeof mac !== "string");
	assert.equal(mac.files[0].finalName, "yt-dlp");
});

test("plan: ffmpeg zip with checksums.sha256 and two executables", () => {
	const p = planInstall("ffmpeg", rel("latest", ["ffmpeg-master-latest-win64-gpl.zip", "checksums.sha256"]), "win32", "x64");
	assert.ok(typeof p !== "string");
	assert.equal(p.archive, "zip");
	assert.deepEqual(p.checksum, { kind: "list", assetName: "checksums.sha256" });
	assert.deepEqual(p.files.map((f) => f.finalName), ["ffmpeg.exe", "ffprobe.exe"]);
	assert.equal(p.version, "2026-11-02");
	assert.match(planInstall("ffmpeg", rel("latest", []), "darwin", "arm64") as string, /Homebrew/);
});

test("plan: deno with .sha256sum, falls back to GitHub digest, refuses without checksum", () => {
	const p = planInstall("deno", rel("v2.9.8", ["deno-x86_64-pc-windows-msvc.zip", "deno-x86_64-pc-windows-msvc.zip.sha256sum"]), "win32", "x64");
	assert.ok(typeof p !== "string");
	assert.deepEqual(p.checksum, { kind: "single", assetNames: ["deno-x86_64-pc-windows-msvc.zip.sha256sum"] });
	assert.equal(p.version, "2.9.8");
	const d = planInstall("deno", rel("v2.9.8", ["deno-x86_64-pc-windows-msvc.zip"], `sha256:${H1}`), "win32", "x64");
	assert.ok(typeof d !== "string");
	assert.deepEqual(d.checksum, { kind: "digest" });
	const n = planInstall("deno", rel("v2.9.8", ["deno-x86_64-pc-windows-msvc.zip"]), "win32", "x64");
	assert.ok(typeof n !== "string");
	assert.deepEqual(n.checksum, { kind: "none" });
	assert.match(planInstall("deno", rel("v2.9.8", ["other.zip"]), "win32", "x64") as string, /has no file named/);
});

test("checksum list parsing", () => {
	const text = `${H1}  yt-dlp\n${H2} *yt-dlp.exe\r\n\nnot a line\n${"c".repeat(64)}  ./sub/yt-dlp_macos\n`;
	const m = parseChecksumList(text);
	assert.equal(m.get("yt-dlp"), H1);
	assert.equal(m.get("yt-dlp.exe"), H2);
	assert.equal(m.get("yt-dlp_macos"), "c".repeat(64));
	assert.equal(m.size, 3);
});

test("extractSha256: list, PowerShell table, bare hash", () => {
	assert.equal(extractSha256(`${H1}  a.zip\n${H2}  b.zip`, "b.zip"), H2);
	const ps = `\r\nAlgorithm       Hash                                                                   Path\r\n---------       ----                                                                   ----\r\nSHA256          ${H1.toUpperCase()}       D:\\a\\deno\\target\\release\\deno-x86_64-pc-windows-msvc.zip\r\n`;
	assert.equal(extractSha256(ps, "deno-x86_64-pc-windows-msvc.zip"), H1);
	assert.equal(extractSha256(`${H2}\n`, "x.zip"), H2);
	assert.equal(extractSha256(`${H1}  a.zip\n${H2}  b.zip`, "c.zip"), null);
});

test("release notes excerpt strips markdown and details", () => {
	const body =
		"#### Important changes\n- **The minimum *required* Python version has been raised to 3.11**\n<details><summary>All changes</summary>\nlots\n</details>\n- Fix [YouTube](https://x) `nsig`\n---\n| a | b |\n- Third\n- Fourth";
	const ex = releaseNotesExcerpt(body, 4);
	assert.equal(ex, "Important changes\n- The minimum required Python version has been raised to 3.11\n- Fix YouTube nsig\n- Third");
	assert.equal(releaseNotesExcerpt(null), "");
	assert.ok(releaseNotesExcerpt("x".repeat(2000)).length <= 600);
});

test("minimum Python from release notes", () => {
	assert.equal(parseMinPython("- The minimum *required* Python version has been raised to 3.11"), "3.11");
	assert.equal(parseMinPython("The minimum supported Python version is now 3.12."), "3.12");
	assert.equal(parseMinPython("nothing here"), null);
});

test("rate limit headers", () => {
	assert.deepEqual(parseRateLimit({ "X-RateLimit-Remaining": "0", "x-ratelimit-reset": "1762200000" }), { remaining: 0, resetAt: 1762200000000 });
	assert.deepEqual(parseRateLimit({}), { remaining: null, resetAt: null });
});

test("version from tag and outdated-extractor errors", () => {
	assert.equal(versionFromTag("v2.9.8"), "2.9.8");
	assert.equal(versionFromTag("2026.10.26"), "2026.10.26");
	assert.ok(looksLikeOutdatedExtractor("ERROR: [youtube] abc: Sign in to confirm you're not a bot"));
	assert.ok(looksLikeOutdatedExtractor("WARNING: nsig extraction failed: Some formats may be missing"));
	assert.ok(looksLikeOutdatedExtractor("ERROR: unable to download video data: HTTP Error 403: Forbidden"));
	assert.ok(!looksLikeOutdatedExtractor("ERROR: [Errno 28] No space left on device"));
});
