const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const HOURLY = 60 * 60_000;

/**
 * The widget knows ahead what to say in the coming days (src/widget/props.ts), but Android only draws it again when
 * asked to, and expo-widgets has no setting for that. Listed before expo-widgets, because the last plugin runs first.
 */
module.exports = (config) =>
  withDangerousMod(config, [
    "android",
    (c) => {
      const file = join(c.modRequest.platformProjectRoot, "app/src/main/res/xml/next_up_info.xml");
      const text = readFileSync(file, "utf8");
      const next = text.replace(/updatePeriodMillis="\d+"/, `updatePeriodMillis="${HOURLY}"`);
      if (!next.includes(`"${HOURLY}"`)) throw new Error("The widget's update period wasn't found. Has expo-widgets changed?");
      writeFileSync(file, next);
      return c;
    },
  ]);
