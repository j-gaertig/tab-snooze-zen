import js from "@eslint/js";
import globals from "globals";

// Globals that Firefox's chrome windows and system modules provide.
const chrome = Object.fromEntries(
  [
    "Services",
    "ChromeUtils",
    "Cc",
    "Ci",
    "Cu",
    "Cr",
    "IOUtils",
    "PathUtils",
    "L10nRegistry",
    "L10nFileSource",
    "Localization",
    "InspectorUtils",
    "gBrowser",
    "gBrowserInit",
    "SessionStore",
    "E10SUtils",
    "TabContextMenu",
    "gZenWorkspaces",
    "gZenPinnedTabManager",
    "ZoomManager",
    "dump",
  ].map(name => [name, "readonly"])
);

export default [
  { ignores: ["node_modules/"] },
  js.configs.recommended,
  {
    files: ["**/*.mjs", "**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...chrome },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      eqeqeq: ["error", "always"],
      "prefer-const": "error",
      "no-var": "error",
      curly: ["error", "all"],
    },
  },
  {
    // Runs as the body of an async function in Marionette (tools/mn.py).
    files: ["tools/test.js"],
    languageOptions: {
      sourceType: "script",
      parserOptions: { ecmaFeatures: { globalReturn: true } },
    },
  },
  {
    files: ["eslint.config.mjs"],
    languageOptions: { globals: globals.node },
  },
];
