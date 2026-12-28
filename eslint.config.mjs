import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";

const KEEP_HABITS_PRIVATE = {
  group: ["**/telemetry/**", "**/behaviour/**", "**/experiments/**"],
  message: "Habits belong to one person. Nothing here may be measured or sent anywhere.",
};
const LEAVE_HABITS_ALONE = {
  group: ["**/habits/**"],
  message: "Habits belong to one person. Only the habits page may read them.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    rules: {
      "array-callback-return": "error",
      "default-case-last": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
      // Ask and tell people things inside the app: `useMessages()`.
      "no-alert": "error",
      "no-duplicate-imports": "error",
      "no-eval": "error",
      "no-implicit-coercion": "error",
      "no-implied-eval": "error",
      "no-return-await": "error",
      "no-template-curly-in-string": "error",
      "no-throw-literal": "error",
      "no-unneeded-ternary": "error",
      "object-shorthand": ["error", "always"],
      "prefer-const": ["error", { destructuring: "all" }],
    },
  },
  // The habits page promises that only the person themself sees what's on it. These two
  // rules keep it and everything that measures use from reaching each other.
  {
    files: ["src/**/habits/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [KEEP_HABITS_PRIVATE] }],
    },
  },
  {
    files: [
      "src/app/admin/**/*.{ts,tsx}",
      "src/app/api/{admin,telemetry}/**/*.{ts,tsx}",
      "src/components/features/{admin,behaviour}/**/*.{ts,tsx}",
      "src/components/telemetry/**/*.{ts,tsx}",
      "src/lib/{assistant,behaviour,experiments,telemetry}/**/*.{ts,tsx}",
      "services/**/*.{ts,mts}",
    ],
    rules: {
      "no-restricted-imports": ["error", { patterns: [LEAVE_HABITS_ALONE] }],
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name=/^(habit[A-Z]|decisionNote)/]",
          message: LEAVE_HABITS_ALONE.message,
        },
      ],
    },
  },
  // `settings.jsx` is a standalone UI/UX design reference mockup (not app code).
  globalIgnores([
    ".next/**",
    "node_modules/**",
    "coverage/**",
    "**/dist/**",
    "tsconfig.tsbuildinfo",
    "settings.jsx",
  ]),
]);
