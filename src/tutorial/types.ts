import type { TutorialMeta } from "../core/tutorialProgress.ts";
import type YtDlpPlugin from "../main.ts";

export type TargetSpec = string | ((plugin: YtDlpPlugin) => HTMLElement | null);

export interface TutorialStep {
	title: string;
	/** One or two sentences. */
	body: string;
	/** Element to highlight: a CSS selector (searched in the whole document) or a function. */
	target?: TargetSpec;
	/** Runs before the step is shown, e.g. to open the settings tab at a category. */
	prepare?: (plugin: YtDlpPlugin) => void | Promise<void>;
	/**
	 * Wait for the user to do the action:
	 * - "click": advance when the target is clicked.
	 * - a function: advance as soon as it returns true (checked a few times per second).
	 * Next is still available, so the user is never stuck.
	 */
	waitFor?: "click" | ((plugin: YtDlpPlugin, target: HTMLElement | null) => boolean);
	/** Shown under the body while waiting, e.g. "Click the highlighted button." */
	actionHint?: string;
}

export interface TutorialDef extends TutorialMeta {
	description: string;
	/** Hide the tutorial when its feature isn't available (e.g. Windows-only features). */
	isAvailable?: () => boolean;
	steps: TutorialStep[];
}
