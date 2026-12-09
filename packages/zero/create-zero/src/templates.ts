import { resolve } from 'node:path'

// ─── Project config ─────────────────────────────────────────────────────────

export type TemplateId = 'app' | 'blog' | 'dashboard' | 'monorepo'

export type RenderMode = 'ssr-stream' | 'ssr-string' | 'ssg' | 'spa' | 'isr'

export type AdapterId = 'vercel' | 'cloudflare' | 'netlify' | 'node' | 'bun' | 'static'

export type AiToolId = 'mcp' | 'claude' | 'cursor' | 'copilot' | 'agents'

export type IntegrationId = 'supabase' | 'email'

export interface ProjectConfig {
  name: string
  targetDir: string
  template: TemplateId
  renderMode: RenderMode
  /**
   * Deployment target. Drives both the vite-config adapter import and the
   * deploy artefacts the scaffolder writes (vercel.json, wrangler.toml, etc.).
   */
  adapter: AdapterId
  features: string[]
  packageStrategy: 'meta' | 'individual'
  /**
   * Backend integrations to scaffold. Each entry writes starter files
   * directly into the user's project (no Pyreon-side wrapper package);
   * the user owns the integration code and updates it independently of
   * Pyreon releases. The `dashboard` template preselects both.
   */
  integrations: IntegrationId[]
  /**
   * AI tooling integrations to scaffold. Each entry maps to a specific file:
   *   - mcp     → `.mcp.json`
   *   - claude  → `CLAUDE.md`
   *   - cursor  → `.cursor/rules/pyreon.md`
   *   - copilot → `.github/copilot-instructions.md`
   *   - agents  → `AGENTS.md` (Codex, Cursor, Copilot, Gemini and others read it)
   * Defaults to `["mcp", "claude", "agents"]`; with `agents`, `CLAUDE.md` is a
   * one-line `@AGENTS.md` import instead of a second copy.
   */
  aiTools: AiToolId[]
  /**
   * The package manager the scaffolder was run through. The generated
   * `.mcp.json`, the template README and the commands in the AI instruction
   * files use it. Default npm (`npx` ships with Node); the monorepo template
   * always uses bun.
   */
  packageManager?: 'bun' | 'npm' | 'pnpm' | 'yarn' | undefined
  /**
   * That package manager's version (from `npm_config_user_agent`). It picks
   * the MCP command: yarn 1 needs `--silent` to keep its banner off the
   * server's stdout, yarn 2+ has no such flag.
   */
  packageManagerVersion?: string | undefined
  /** Framework compat mode — configures vite plugin for React/Vue/Solid/Preact migration */
  compat: 'none' | 'react' | 'vue' | 'solid' | 'preact'
  /** Include @pyreon/lint with recommended preset */
  lint: boolean
  /**
   * Wire `zero({ typedRoutes: true })` — `<Link href>` autocompletes real
   * route paths + rejects typos at compile time. The generated
   * `src/pyreon-routes.d.ts` is gitignored by the shared template. Default
   * ON for new apps (there is no cost: the file regenerates on route
   * add/remove and `RouteHref` still accepts any string for dynamic paths).
   */
  typedRoutes: boolean
}

// ─── Feature categories + presets ──────────────────────────────────────────

/**
 * Feature categories — used by the grouped multiselect prompt and the
 * preset shortcuts. Each feature key must exist in `FEATURES` below.
 * Ordering matches the visual order in the prompt.
 */
export const FEATURE_CATEGORIES = {
  state: {
    label: 'State management',
    features: ['store', 'state-tree', 'storage', 'url-state'] as const,
  },
  forms: {
    label: 'Forms + validation',
    features: ['forms', 'feature'] as const,
  },
  data: {
    label: 'Data fetching + transforms',
    features: ['query', 'rx'] as const,
  },
  ui: {
    label: 'UI primitives + animation',
    features: ['styler', 'elements', 'animations', 'coolgrid'] as const,
  },
  collections: {
    label: 'Collections + tables',
    features: ['table', 'virtual'] as const,
  },
  interactive: {
    label: 'Interactive widgets',
    features: ['charts', 'code', 'flow', 'toast'] as const,
  },
  i18n: {
    label: 'Internationalization + accessibility',
    features: ['i18n', 'hotkeys', 'permissions'] as const,
  },
  utility: {
    label: 'Utility hooks',
    features: ['hooks'] as const,
  },
} as const

/**
 * Atomic preset shortcuts. Each preset is a (mode, adapter, feature set)
 * triple — picked via `--preset <name>`. Per-feature flags
 * (`--with-X` / `--no-X`) compose on top of the preset.
 *
 * Templates remain orthogonal — a preset doesn't pick the template; it
 * just sets the feature/mode/adapter trio that's reasonable for any
 * chosen template.
 */
export const PRESETS = {
  minimal: {
    label: 'Minimal — no features, SPA, static deploy',
    features: [] as readonly string[],
    mode: 'spa' as const,
    adapter: 'static' as const,
  },
  standard: {
    label: "Standard — store + query + forms (today's `app` defaults)",
    features: ['store', 'query', 'forms'] as readonly string[],
    mode: 'ssr-stream' as const,
    adapter: 'vercel' as const,
  },
  dashboard: {
    label: 'Dashboard — standard + table + charts',
    features: ['store', 'query', 'forms', 'table', 'charts'] as readonly string[],
    mode: 'ssr-stream' as const,
    adapter: 'vercel' as const,
  },
  full: {
    label: 'Full — every feature on',
    features: [
      'store',
      'state-tree',
      'storage',
      'url-state',
      'forms',
      'feature',
      'query',
      'rx',
      'styler',
      'elements',
      'animations',
      'coolgrid',
      'table',
      'virtual',
      'charts',
      'code',
      'flow',
      'toast',
      'i18n',
      'hotkeys',
      'permissions',
      'hooks',
    ] as readonly string[],
    mode: 'ssr-stream' as const,
    adapter: 'vercel' as const,
  },
} as const

export type PresetId = keyof typeof PRESETS

// ─── Feature definitions ────────────────────────────────────────────────────

export const FEATURES = {
  store: {
    label: 'State Management (@pyreon/store)',
    deps: ['@pyreon/store'],
  },
  query: {
    label: 'Data Fetching (@pyreon/query)',
    deps: ['@pyreon/query', '@tanstack/query-core'],
  },
  forms: {
    label: 'Forms + Validation (@pyreon/form, @pyreon/validation)',
    deps: ['@pyreon/form', '@pyreon/validation', 'zod'],
  },
  feature: {
    label: 'Feature CRUD (@pyreon/feature) — includes store, query, forms',
    deps: [
      '@pyreon/feature',
      '@pyreon/store',
      '@pyreon/query',
      '@pyreon/form',
      '@pyreon/validation',
      '@tanstack/query-core',
      'zod',
    ],
  },
  i18n: {
    label: 'Internationalization (@pyreon/i18n)',
    deps: ['@pyreon/i18n'],
  },
  table: {
    label: 'Tables (@pyreon/table)',
    // `@tanstack/table-core` is NOT installed directly: @pyreon/table owns the
    // version and re-exports the whole author surface (features, row models,
    // built-in fns, types). A scaffolded app importing table-core itself would
    // risk a second, drifting copy — and under v9's feature-object model a
    // mismatched copy produces confusing type errors rather than a clean failure.
    deps: ['@pyreon/table'],
  },
  virtual: {
    label: 'Virtual Lists (@pyreon/virtual)',
    deps: ['@pyreon/virtual', '@tanstack/virtual-core'],
  },
  styler: {
    label: 'CSS-in-JS (@pyreon/styler)',
    deps: ['@pyreon/styler', '@pyreon/ui-core'],
  },
  elements: {
    label: 'UI Elements (@pyreon/elements, @pyreon/coolgrid)',
    deps: ['@pyreon/elements', '@pyreon/coolgrid', '@pyreon/unistyle', '@pyreon/ui-core'],
  },
  animations: {
    label: 'Animations (@pyreon/kinetic + 120 presets)',
    deps: ['@pyreon/kinetic', '@pyreon/kinetic-presets'],
  },
  hooks: {
    label: 'Hooks (@pyreon/hooks — 25+ signal-based utilities)',
    deps: ['@pyreon/hooks'],
  },
  charts: {
    label: 'Charts (@pyreon/charts — marks as JSX, web + iOS + Android)',
    deps: ['@pyreon/charts'],
  },
  hotkeys: {
    label: 'Hotkeys (@pyreon/hotkeys — keyboard shortcuts)',
    deps: ['@pyreon/hotkeys'],
  },
  storage: {
    label: 'Storage (@pyreon/storage — localStorage, cookies, IndexedDB)',
    deps: ['@pyreon/storage'],
  },
  flow: {
    label: 'Flow Diagrams (@pyreon/flow — reactive node graphs)',
    deps: ['@pyreon/flow'],
  },
  code: {
    label: 'Code Editor (@pyreon/code — CodeMirror 6)',
    deps: ['@pyreon/code'],
  },
  toast: {
    label: 'Toast Notifications (@pyreon/toast)',
    deps: ['@pyreon/toast'],
  },
  permissions: {
    label: 'Permissions (@pyreon/permissions — RBAC, feature flags)',
    deps: ['@pyreon/permissions'],
  },
  'url-state': {
    label: 'URL State (@pyreon/url-state — URL-synced params)',
    deps: ['@pyreon/url-state'],
  },
  rx: {
    label: 'Reactive Transforms (@pyreon/rx — filter, map, sortBy, groupBy)',
    deps: ['@pyreon/rx'],
  },
  'state-tree': {
    label: 'State Tree (@pyreon/state-tree — models, snapshots, patches)',
    deps: ['@pyreon/state-tree'],
  },
  coolgrid: {
    label: 'Responsive Grid (@pyreon/coolgrid)',
    deps: ['@pyreon/coolgrid'],
  },
} as const

export type FeatureKey = keyof typeof FEATURES

// ─── Template registry ──────────────────────────────────────────────────────

export interface TemplateMeta {
  id: TemplateId
  label: string
  hint: string
  /** Default rendering mode if the user does not override it. */
  defaultMode: RenderMode
  /** Default feature set preselected in the multiselect. */
  defaultFeatures: readonly FeatureKey[]
  /**
   * If true, the template forces its `defaultMode` and skips the rendering-
   * mode prompt. Used by templates whose architecture only makes sense in
   * one mode (blog → SSG, dashboard → SSR-stream).
   */
  forcesMode: boolean
  /** Adapters this template supports. Used to filter the deploy prompt. */
  adapters: readonly AdapterId[]
  /** Default adapter (must be a member of `adapters`). */
  defaultAdapter: AdapterId
  /** Integrations preselected in the multiselect for this template. */
  defaultIntegrations: readonly IntegrationId[]
}

export const TEMPLATES: Record<TemplateId, TemplateMeta> = {
  app: {
    id: 'app',
    label: 'App',
    hint: 'full-featured starter — counter, posts, layout, admin route group',
    defaultMode: 'ssr-stream',
    defaultFeatures: ['store', 'query', 'forms'],
    forcesMode: false,
    adapters: ['vercel', 'cloudflare', 'netlify', 'node', 'bun', 'static'],
    defaultAdapter: 'vercel',
    defaultIntegrations: [],
  },
  blog: {
    id: 'blog',
    label: 'Blog',
    hint: 'SSG markdown blog with RSS feed and SEO',
    defaultMode: 'ssg',
    defaultFeatures: [],
    forcesMode: true,
    // Static-first: blog doesn't need a runtime, so node/bun are excluded.
    adapters: ['static', 'vercel', 'cloudflare', 'netlify'],
    defaultAdapter: 'static',
    defaultIntegrations: [],
  },
  dashboard: {
    id: 'dashboard',
    label: 'Dashboard',
    hint: 'SaaS-shape SSR app — auth-gated routes, full integration suite available',
    defaultMode: 'ssr-stream',
    defaultFeatures: ['store', 'query', 'forms', 'table'],
    forcesMode: true,
    // Server-required: 'static' excluded since auth/db need a runtime.
    adapters: ['vercel', 'cloudflare', 'netlify', 'node', 'bun'],
    defaultAdapter: 'vercel',
    defaultIntegrations: ['supabase', 'email'],
  },
  monorepo: {
    id: 'monorepo',
    label: 'Monorepo',
    hint: 'Bun workspaces — apps/web/ + packages/ui/ + packages/types/',
    defaultMode: 'ssr-stream',
    // Web app gets the `app` template's feature defaults — sensible starting
    // point for the most common monorepo shape.
    defaultFeatures: ['store', 'query', 'forms'],
    forcesMode: false,
    adapters: ['vercel', 'cloudflare', 'netlify', 'node', 'bun', 'static'],
    defaultAdapter: 'vercel',
    defaultIntegrations: [],
  },
}

// ─── Template directories ───────────────────────────────────────────────────

const TEMPLATES_ROOT = resolve(import.meta.dirname, '../templates')

export function templateDir(id: TemplateId): string {
  return resolve(TEMPLATES_ROOT, id)
}
