/**
 * Every setting the plugin has, in display order. Register new settings in the module for their
 * category and make sure they appear here (rule 5 in CLAUDE.md).
 */

import { validateRegistry, type SettingDef } from "../registry.ts";
import { advancedSettings } from "./advanced.ts";
import { toolSettings } from "./tools.ts";
import { tutorialSettings } from "./tutorials.ts";

export const ALL_SETTINGS: SettingDef[] = [...toolSettings, ...tutorialSettings, ...advancedSettings];

validateRegistry(ALL_SETTINGS);
