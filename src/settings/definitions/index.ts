/**
 * Every setting the plugin has, in display order. Register new settings in the module for their
 * category and make sure they appear here (rule 5 in CLAUDE.md).
 */

import { validateRegistry, type SettingDef } from "../registry.ts";
import { advancedSettings } from "./advanced.ts";
import { downloadSettings } from "./downloads.ts";
import { folderSettings } from "./folders.ts";
import { hostsSettings } from "./hosts.ts";
import { interfaceSettings } from "./interface.ts";
import { noteSettings } from "./note.ts";
import { pluginFolderSettings } from "./pluginFolders.ts";
import { networkSettings } from "./network.ts";
import { presetSettings } from "./presets.ts";
import { subtitleSettings } from "./subtitles.ts";
import { toolSettings } from "./tools.ts";
import { tutorialSettings } from "./tutorials.ts";
import { updateSettings } from "./updates.ts";

export const ALL_SETTINGS: SettingDef[] = [
	...toolSettings,
	...updateSettings,
	...downloadSettings,
	...presetSettings,
	...subtitleSettings,
	...folderSettings,
	...pluginFolderSettings,
	...noteSettings,
	...interfaceSettings,
	...networkSettings,
	...hostsSettings,
	...tutorialSettings,
	...advancedSettings,
];

validateRegistry(ALL_SETTINGS);
