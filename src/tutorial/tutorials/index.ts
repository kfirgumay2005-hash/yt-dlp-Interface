/**
 * All tutorials. Every feature has one (rule 2 in CLAUDE.md). Bump a tutorial's version when its
 * feature changes so users are offered it again.
 */

import type { TutorialDef } from "../types.ts";
import { firstDownloadTutorial } from "./firstDownload.ts";
import { rightClickTutorial } from "./rightClick.ts";
import { clipsTutorial } from "./clips.ts";
import { subtitlesTutorial } from "./subtitles.ts";
import { settingsSearchTutorial } from "./settingsSearch.ts";
import { updatesTutorial } from "./updates.ts";
import { welcomeTutorial } from "./welcome.ts";

export const ALL_TUTORIALS: TutorialDef[] = [welcomeTutorial, firstDownloadTutorial, rightClickTutorial, clipsTutorial, subtitlesTutorial, updatesTutorial, settingsSearchTutorial];
