const { mkdirSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

/**
 * A release build leaves out resources that nothing refers to. The alarm sound is looked up by its name
 * while the app runs, which the shrinker can't see, so it has to be told.
 * The file must not be called keep.xml: React Native makes one with that name, and only one of the two would count.
 */
module.exports = (config) =>
  withDangerousMod(config, [
    "android",
    (c) => {
      const raw = join(c.modRequest.platformProjectRoot, "app/src/main/res/raw");
      mkdirSync(raw, { recursive: true });
      writeFileSync(join(raw, "keel_keep.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@raw/keel_bell" />\n`);
      return c;
    },
  ]);
