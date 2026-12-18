import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettierConfig from "eslint-config-prettier";
import boundaries from "eslint-plugin-boundaries";

const FORBIDDEN_ADMIN_DB_PACKAGES = ["drizzle-kit", "drizzle-kit/*", "@supabase/*"];

const FORBIDDEN_RUNTIME_DB_PACKAGES = ["drizzle-orm", "drizzle-orm/*", "pg", "pg/*"];

const FORBIDDEN_DB_PACKAGES = [...FORBIDDEN_RUNTIME_DB_PACKAGES, ...FORBIDDEN_ADMIN_DB_PACKAGES];

const ALL_NON_DRIZZLE_LAYERS = [
  "domain",
  "validation",
  "lib",
  "infrastructure",
  "repositories",
  "services",
  "agent-tools",
  "agent-agents",
  "agent-orchestrator",
  "agent-models",
  "app-api",
  "app-ui",
  "components",
  "lib-frontend",
];

const ALL_LAYER_TYPES = [...ALL_NON_DRIZZLE_LAYERS, "repositories-drizzle"];

function layerImportPatterns(layerPath) {
  return [
    `@/${layerPath}`,
    `@/${layerPath}/*`,
    `../${layerPath}`,
    `../${layerPath}/*`,
    `../../${layerPath}`,
    `../../${layerPath}/*`,
    `../../../${layerPath}`,
    `../../../${layerPath}/*`,
  ];
}

function buildRestrictedImports({
  forbidNext = true,
  forbidLayers = [],
  forbiddenDbPackages = FORBIDDEN_DB_PACKAGES,
}) {
  const patterns = [
    {
      group: forbiddenDbPackages,
      message:
        "Database packages (drizzle-orm, pg) are allowed only in src/repositories/drizzle/**; drizzle-kit and @supabase/* are forbidden in src/**.",
    },
  ];

  if (forbidNext) {
    patterns.push({
      group: ["next", "next/*"],
      message: "Next.js imports are forbidden outside src/app/api (and future src/components).",
    });
  }

  for (const layerPath of forbidLayers) {
    patterns.push({
      group: layerImportPatterns(layerPath),
      message: `Importing from '${layerPath}' is forbidden by the §3.2 architectural boundary matrix.`,
    });
  }

  return ["error", { patterns }];
}

const eslintConfig = [
  {
    ignores: [".next/**", "out/**", "build/**", "coverage/**", "node_modules/**", "next-env.d.ts"],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: {
      boundaries,
    },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
          project: "./tsconfig.json",
        },
        node: true,
      },
      "boundaries/elements": [
        { type: "app-api", pattern: "src/app/api/**", partialMatch: false },
        { type: "app-ui", pattern: "src/app/**", partialMatch: false },
        { type: "agent-orchestrator", pattern: "src/agent/orchestrator/**", partialMatch: false },
        { type: "agent-agents", pattern: "src/agent/agents/**", partialMatch: false },
        { type: "agent-tools", pattern: "src/agent/tools/**", partialMatch: false },
        { type: "agent-models", pattern: "src/agent/models/**", partialMatch: false },
        { type: "services", pattern: "src/services/**", partialMatch: false },
        {
          type: "repositories-drizzle",
          pattern: "src/repositories/drizzle/**",
          partialMatch: false,
        },
        {
          type: "repositories",
          pattern: "src/repositories/**",
          partialMatch: false,
        },
        { type: "validation", pattern: "src/validation/**", partialMatch: false },
        { type: "domain", pattern: "src/domain/**", partialMatch: false },
        { type: "infrastructure", pattern: "src/infrastructure/**", partialMatch: false },
        { type: "lib-frontend", pattern: "src/lib/frontend/**", partialMatch: false },
        { type: "lib", pattern: "src/lib/**", partialMatch: false },
        { type: "components", pattern: "src/components/**", partialMatch: false },
      ],
    },
    rules: {
      "boundaries/no-unknown-files": ["error"],
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          checkAllOrigins: true,
          policies: [
            {
              from: {
                element: {
                  type: [
                    "infrastructure",
                    "repositories",
                    "repositories-drizzle",
                    "services",
                    "agent-tools",
                    "agent-agents",
                    "agent-orchestrator",
                    "agent-models",
                    "app-api",
                    "app-ui",
                    "components",
                    "lib-frontend",
                  ],
                },
              },
              allow: { to: { origin: "core" } },
            },
            {
              from: { element: { type: ALL_LAYER_TYPES } },
              allow: { to: { origin: "external" } },
            },
            {
              from: { element: { type: ALL_LAYER_TYPES } },
              disallow: {
                to: {
                  module: {
                    source: FORBIDDEN_ADMIN_DB_PACKAGES,
                  },
                },
              },
              message:
                "drizzle-kit and @supabase/* packages are strictly forbidden across all src/** layers.",
            },
            {
              from: { element: { type: ALL_NON_DRIZZLE_LAYERS } },
              disallow: {
                to: {
                  module: {
                    source: FORBIDDEN_RUNTIME_DB_PACKAGES,
                  },
                },
              },
              message:
                "Database runtime packages (drizzle-orm, pg) are strictly confined to src/repositories/drizzle/**.",
            },
            {
              from: {
                element: {
                  type: [
                    "domain",
                    "validation",
                    "lib",
                    "infrastructure",
                    "repositories",
                    "repositories-drizzle",
                    "services",
                    "agent-tools",
                    "agent-agents",
                    "agent-orchestrator",
                    "agent-models",
                  ],
                },
              },
              disallow: {
                to: {
                  module: {
                    source: ["next", "next/*"],
                  },
                },
              },
              message: "Next.js imports are forbidden outside app/api (and future components).",
            },
            {
              from: { element: { type: "domain" } },
              allow: { to: { element: { type: ["domain", "lib"] } } },
            },
            {
              from: { element: { type: "validation" } },
              allow: { to: { element: { type: ["validation", "domain", "lib"] } } },
            },
            {
              from: { element: { type: "lib" } },
              allow: { to: { element: { type: ["lib", "domain"] } } },
            },
            {
              from: { element: { type: "infrastructure" } },
              allow: {
                to: { element: { type: ["infrastructure", "domain", "validation", "lib"] } },
              },
            },
            {
              from: { element: { type: "repositories" } },
              allow: {
                to: { element: { type: ["repositories", "domain", "infrastructure", "lib"] } },
              },
            },
            {
              from: { element: { type: "repositories-drizzle" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "repositories-drizzle",
                      "repositories",
                      "domain",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "services" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "services",
                      "domain",
                      "validation",
                      "repositories",
                      "repositories-drizzle",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "agent-tools" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "agent-tools",
                      "services",
                      "validation",
                      "domain",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "agent-agents" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "agent-agents",
                      "agent-tools",
                      "agent-models",
                      "validation",
                      "domain",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "agent-orchestrator" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "agent-orchestrator",
                      "agent-agents",
                      "agent-tools",
                      "agent-models",
                      "domain",
                      "validation",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "agent-models" } },
              allow: {
                to: { element: { type: ["agent-models", "domain", "infrastructure", "lib"] } },
              },
            },
            {
              from: { element: { type: "app-api" } },
              allow: {
                to: {
                  element: {
                    type: [
                      "app-api",
                      "services",
                      "agent-orchestrator",
                      "validation",
                      "domain",
                      "infrastructure",
                      "lib",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "lib-frontend" } },
              allow: { to: { element: { type: ["lib-frontend", "lib"] } } },
            },
            {
              from: { element: { type: "components" } },
              allow: { to: { element: { type: ["components", "lib-frontend", "lib"] } } },
            },
            {
              from: { element: { type: "app-ui" } },
              allow: { to: { element: { type: ["app-ui", "components", "lib-frontend", "lib"] } } },
            },
          ],
        },
      ],
    },
  },
  // Per-layer AST import restrictions (covers both resolved and not-yet-materialized module targets)
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/validation/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "validation",
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/infrastructure/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: ["repositories", "services", "agent", "app/api", "components"],
      }),
    },
  },
  {
    files: ["src/repositories/*.ts", "src/repositories/in-memory/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "repositories/drizzle",
          "validation",
          "services",
          "agent",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/repositories/drizzle/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: ["validation", "services", "agent", "app/api", "components"],
        forbiddenDbPackages: FORBIDDEN_ADMIN_DB_PACKAGES,
      }),
    },
  },
  {
    files: ["src/services/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: ["agent", "app/api", "components"],
      }),
    },
  },
  {
    files: ["src/agent/tools/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "repositories",
          "agent/agents",
          "agent/orchestrator",
          "agent/models",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/agent/agents/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: ["repositories", "services", "agent/orchestrator", "app/api", "components"],
      }),
    },
  },
  {
    files: ["src/agent/orchestrator/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: ["repositories", "services", "app/api", "components"],
      }),
    },
  },
  {
    files: ["src/agent/models/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "repositories",
          "services",
          "validation",
          "agent/tools",
          "agent/agents",
          "agent/orchestrator",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/app/api/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: false,
        forbidLayers: [
          "repositories",
          "repositories/drizzle",
          "agent/agents",
          "agent/tools",
          "agent/models",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/lib/frontend/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: true,
        forbidLayers: [
          "domain",
          "validation",
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "app/api",
          "components",
        ],
      }),
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: false,
        forbidLayers: [
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "domain",
          "validation",
          "app/api",
        ],
      }),
    },
  },
  {
    files: ["src/app/**/*.{ts,tsx}"],
    ignores: ["src/app/api/**"],
    rules: {
      "no-restricted-imports": buildRestrictedImports({
        forbidNext: false,
        forbidLayers: [
          "repositories",
          "services",
          "agent",
          "infrastructure",
          "domain",
          "validation",
          "app/api",
        ],
      }),
    },
  },
  prettierConfig,
];

export default eslintConfig;
