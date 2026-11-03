import { test } from "node:test";
import assert from "node:assert/strict";
import {
	compareVersions,
	ffmpegBuildDate,
	isNewer,
	meetsMinimum,
	parseDenoVersion,
	parseFfmpegVersion,
	parsePythonVersion,
	parseYtDlpVersion,
	versionSegments,
} from "../src/core/versions.ts";

test("versionSegments", () => {
	assert.deepEqual(versionSegments("2026.10.26"), [2026, 10, 26]);
	assert.deepEqual(versionSegments("v2.9.8"), [2, 9, 8]);
	assert.deepEqual(versionSegments("3.14.0rc1"), [3, 14, 0]);
	assert.deepEqual(versionSegments("N-121234-g1"), []);
});

test("yt-dlp date versions compare by date, not as strings", () => {
	assert.equal(compareVersions("2026.10.26", "2026.9.30"), 1);
	assert.equal(compareVersions("2026.01.05", "2025.12.31"), 1);
	assert.equal(compareVersions("2026.10.26", "2026.10.26"), 0);
	assert.equal(compareVersions("2026.1.5", "2026.01.05"), 0);
	assert.ok(isNewer("2026.10.31", "2026.10.26"));
	assert.ok(!isNewer("2026.10.26", "2026.10.31"));
});

test("nightly build suffix is newer than the plain date", () => {
	assert.ok(isNewer("2026.10.26.232853", "2026.10.26"));
	assert.ok(isNewer("2026.10.27", "2026.10.26.232853"));
});

test("semver-ish and minimum checks", () => {
	assert.ok(meetsMinimum("3.11.0", "3.11"));
	assert.ok(meetsMinimum("3.14.0", "3.11"));
	assert.ok(!meetsMinimum("3.9.13", "3.11"));
	assert.ok(!meetsMinimum("3.10.12", "3.11"));
	assert.equal(compareVersions("v2.9.8", "2.10.0"), -1);
});

test("unparseable versions sort first", () => {
	assert.equal(compareVersions("garbage", "1.0"), -1);
	assert.equal(compareVersions("1.0", "garbage"), 1);
	assert.equal(compareVersions("x", "y"), 0);
});

test("parse tool version output", () => {
	assert.equal(parseYtDlpVersion("2026.10.26\n"), "2026.10.26");
	assert.equal(parseYtDlpVersion("\r\n2026.10.31.232853\r\n"), "2026.10.31.232853");
	assert.equal(parseYtDlpVersion("Usage: yt-dlp"), null);
	assert.equal(
		parseFfmpegVersion("ffmpeg version 9.0-full_build-www.gyan.dev Copyright (c) 2000-2026 the FFmpeg developers\nbuilt with gcc"),
		"9.0-full_build-www.gyan.dev",
	);
	assert.equal(parseFfmpegVersion("ffprobe version N-121234-g1a2b3c4-20261102 Copyright"), "N-121234-g1a2b3c4-20261102");
	assert.equal(parseDenoVersion("deno 2.9.8 (stable, release, x86_64-pc-windows-msvc)\nv8 14.0\ntypescript 5.9"), "2.9.8");
	assert.equal(parsePythonVersion("Python 3.14.0\r\n"), "3.14.0");
	assert.equal(parsePythonVersion("nothing"), null);
});

test("ffmpeg build date", () => {
	assert.equal(ffmpegBuildDate("N-121234-g1a2b3c4-20261102"), "2026-11-02");
	assert.equal(ffmpegBuildDate("9.0-full_build-www.gyan.dev"), null);
});
