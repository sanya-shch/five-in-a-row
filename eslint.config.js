import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["dist", "coverage", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { "@stylistic": stylistic },
    rules: {
      // project convention: short comments use "//" lines, never block comments
      "@stylistic/multiline-comment-style": [
        "error",
        "separate-lines",
        { checkJSDoc: true },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true },
      ],
    },
  },
  {
    // the pure game core must never reach into network, app or UI code
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/net/**", "**/app/**", "**/ui/**"],
              message: "src/core must stay free of network, app and UI code.",
            },
          ],
        },
      ],
    },
  },
  {
    // transport and protocol code must not reach into app state or the DOM
    files: ["src/net/**/*.ts"],
    ignores: ["src/net/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/app/**", "**/ui/**"],
              message: "src/net must not depend on src/app or src/ui.",
            },
          ],
        },
      ],
    },
  },
  {
    // application state and sessions know nothing about the DOM layer
    files: ["src/app/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/ui/**"],
              message: "src/app must not depend on src/ui.",
            },
          ],
        },
      ],
    },
  },
  {
    // plain JS config files sit outside the TS project: no type-aware rules
    files: ["**/*.js"],
    ...tseslint.configs.disableTypeChecked,
  },
];
