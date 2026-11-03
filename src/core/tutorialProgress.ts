/**
 * Tutorial progress bookkeeping: which tutorials are new or changed since the user last saw them,
 * and how completing / dismissing them updates the saved state. Pure.
 */

import type { TutorialProgressState } from "./settings.ts";

export interface TutorialMeta {
	id: string;
	title: string;
	/** Bump when the feature (and so the tutorial) changes; users get offered it again. */
	version: number;
	/** The welcome tutorial is offered by the first-run flow instead of as a "new feature". */
	firstRun?: boolean;
}

export interface TutorialOffer {
	id: string;
	title: string;
	reason: "new" | "updated";
}

/**
 * On first run every existing tutorial becomes "known" at its current version (nothing is a
 * "new feature" to a new user), so only the welcome tutorial is offered.
 */
export function markAllKnown(state: TutorialProgressState, tutorials: readonly TutorialMeta[]): TutorialProgressState {
	const known = { ...state.known };
	for (const t of tutorials) known[t.id] = Math.max(known[t.id] ?? 0, t.version);
	return { ...state, known };
}

/** Tutorials to offer after a plugin update: unseen ids are "new", higher versions are "updated". */
export function tutorialsToOffer(state: TutorialProgressState, tutorials: readonly TutorialMeta[]): TutorialOffer[] {
	const out: TutorialOffer[] = [];
	for (const t of tutorials) {
		if (t.firstRun) continue;
		const known = state.known[t.id];
		const completed = state.completed[t.id] ?? 0;
		if (completed >= t.version) continue;
		if (known === undefined) out.push({ id: t.id, title: t.title, reason: "new" });
		else if (known < t.version) out.push({ id: t.id, title: t.title, reason: "updated" });
	}
	return out;
}

/** The user saw the offer (chose "Later" or started it): don't offer this version again. */
export function markOffered(state: TutorialProgressState, t: TutorialMeta): TutorialProgressState {
	return { ...state, known: { ...state.known, [t.id]: Math.max(state.known[t.id] ?? 0, t.version) } };
}

export function markCompleted(state: TutorialProgressState, t: TutorialMeta): TutorialProgressState {
	const next = markOffered(state, t);
	const resume = next.resume?.id === t.id ? undefined : next.resume;
	return { ...next, completed: { ...next.completed, [t.id]: t.version }, resume };
}

export function setResume(state: TutorialProgressState, id: string, step: number): TutorialProgressState {
	return { ...state, resume: { id, step } };
}

export function clearResume(state: TutorialProgressState): TutorialProgressState {
	return { ...state, resume: undefined };
}

export type TutorialStatus = "completed" | "outdated" | "not-started";

export function tutorialStatus(state: TutorialProgressState, t: TutorialMeta): TutorialStatus {
	const c = state.completed[t.id];
	if (c === undefined) return "not-started";
	return c >= t.version ? "completed" : "outdated";
}

/** Forget which tutorials were completed. "Known" is kept so nothing is re-offered as a new feature. */
export function resetProgress(state: TutorialProgressState): TutorialProgressState {
	return { completed: {}, known: { ...state.known } };
}
