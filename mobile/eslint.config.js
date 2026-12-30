const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expo,
  { ignores: ["dist/*", "android/*", ".expo/*"] },
  // TypeScript checks namespaces itself, and knows the ones that only exist at run time.
  { files: ["**/*.ts", "**/*.tsx"], rules: { "@typescript-eslint/array-type": "off", "import/namespace": "off" } },
  { files: ["scripts/**"], languageOptions: { globals: { Buffer: "readonly", console: "readonly", process: "readonly" } } },
]);
