/**
 * Every setting the plugin has, in display order. Register new settings in the module for their
 * category and make sure they appear here (rule 5 in CLAUDE.md).
 */

import { validateRegistry, type SettingDef } from "../registry.ts";
import { advancedSettings } from "./advanced.ts";
import { networkSettings } from "./network.ts";
import { toolSettings } from "./tools.ts";
import { tutorialSettings } from "./tutorials.ts";
import { updateSettings } from "./updates.ts";

export const ALL_SETTINGS: SettingDef[] = [...toolSettings, ...updateSettings, ...networkSettings, ...tutorialSettings, ...advancedSettings];

validateRegistry(ALL_SETTINGS);
