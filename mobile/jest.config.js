const expo = require("jest-expo/jest-preset");

/** Icons are published as ES modules, one file each, so tests have to compile them. */
const [compile] = Object.entries(expo.transform).filter(([files]) => files === "\\.[jt]sx?$").map(([, how]) => how);

module.exports = {
  preset: "jest-expo",
  setupFiles: ["<rootDir>/jest.setup.js"],
  resolver: "react-native-reanimated/jest/resolver",
  testPathIgnorePatterns: ["/node_modules/", "/android/"],
  moduleNameMapper: { "^@pa/shared$": "<rootDir>/../packages/shared/src/index.ts" },
  modulePaths: ["<rootDir>/node_modules"],
  transform: { "\\.mjs$": compile },
  transformIgnorePatterns: expo.transformIgnorePatterns.map((p) => p.replace("(.pnpm|", "(.pnpm|lucide-react-native|")),
};
