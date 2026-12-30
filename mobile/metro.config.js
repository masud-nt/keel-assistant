const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
const shared = path.resolve(__dirname, "../packages/shared");

// The date, planning and search logic is shared with the server and lives outside this folder.
config.watchFolders = [...(config.watchFolders ?? []), shared];
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules")];
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, "@pa/shared": path.join(shared, "src") };

module.exports = config;
