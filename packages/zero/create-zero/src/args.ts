import {
  type AdapterId,
  type AiToolId,
  FEATURES,
  type IntegrationId,
  type PresetId,
  PRESETS,
  type RenderMode,
  type TemplateId,
} from './templates'

/**
 * Parsed CLI arguments. Every field is optional — fields with a value
 * short-circuit the corresponding prompt in `runPrompts`. The arg parser
 * is intentionally lightweight (no `commander` / `yargs`) since the flag
 * surface is small and stable.
 */
export interface CliArgs {
  /** Positional project name (first non-flag arg). */
  name: string | undefined
  /** Skip every prompt that has a usable default. */
  yes: boolean
  /** Print --help and exit. Resolved by the entry point, not stored here. */
  help: boolean

  template: TemplateId | undefined
  adapter: AdapterId | undefined
  mode: RenderMode | undefined
  /** Explicit feature list (--features csv). Mutually exclusive with --preset + --with/--no. */
  features: string[] | undefined
  /** Preset shortcut — composes with --with-X / --no-X overrides. */
  preset: PresetId | undefined
  /** Per-feature additive flags (--with-store). Keys are feature IDs. */
  withFeatures: Set<string>
  /** Per-feature subtractive flags (--no-store). Keys are feature IDs. */
  withoutFeatures: Set<string>
  integrations: IntegrationId[] | undefined
  ai: AiToolId[] | undefined
  compat: 'none' | 'react' | 'vue' | 'solid' | 'preact' | undefined
  packageStrategy: 'meta' | 'individual' | undefined
  lint: boolean | undefined
  typedRoutes: boolean | undefined
}

const TEMPLATE_VALUES: TemplateId[] = ['app', 'blog', 'dashboard', 'monorepo']

const ADAPTER_VALUES: AdapterId[] = [
  'vercel',
  'cloudflare',
  'netlify',
  'node',
  'bun',
  'static',
]

const MODE_VALUES: RenderMode[] = ['ssr-stream', 'ssr-string', 'ssg', 'spa', 'isr']
const INTEGRATION_VALUES: IntegrationId[] = ['supabase', 'email']
const AI_VALUES: AiToolId[] = ['mcp', 'claude', 'cursor', 'copilot', 'agents']
type CompatId = 'none' | 'react' | 'vue' | 'solid' | 'preact'
type PackageStrategy = 'meta' | 'individual'

const COMPAT_VALUES: CompatId[] = ['none', 'react', 'vue', 'solid', 'preact']
const PKG_STRATEGY_VALUES: PackageStrategy[] = ['meta', 'individual']
const PRESET_VALUES: PresetId[] = Object.keys(PRESETS) as PresetId[]
const FEATURE_KEYS: ReadonlySet<string> = new Set(Object.keys(FEATURES))

export function parseArgs(argv: readonly string[]): CliArgs {
  const out: CliArgs = {
    name: undefined,
    yes: false,
    help: false,
    template: undefined,
    adapter: undefined,
    mode: undefined,
    features: undefined,
    preset: undefined,
    withFeatures: new Set(),
    withoutFeatures: new Set(),
    integrations: undefined,
    ai: undefined,
    compat: undefined,
    packageStrategy: undefined,
    lint: undefined,
    typedRoutes: undefined,
  }

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === undefined) continue

    // Flags: `--flag value`, `--flag=value`, or boolean `--flag` / `--no-flag`
    if (a.startsWith('--') || a === '-h') {
      const eq = a.indexOf('=')
      const key = eq >= 0 ? a.slice(2, eq) : a.startsWith('--') ? a.slice(2) : 'h'
      const inlineValue = eq >= 0 ? a.slice(eq + 1) : undefined

      const consumeValue = (): string | undefined => {
        if (inlineValue !== undefined) return inlineValue
        const next = argv[i + 1]
        if (next === undefined || next.startsWith('--')) return undefined
        i++

        return next
      }

      // Per-feature additive / subtractive flags: --with-store / --no-i18n
      if (key.startsWith('with-') && key.length > 5) {
        const feat = key.slice(5)
        if (!FEATURE_KEYS.has(feat)) {
          throw new Error(
            `Unknown feature in --with-${feat}. Known features: ${[...FEATURE_KEYS].sort().join(', ')}.`,
          )
        }
        out.withFeatures.add(feat)
        continue
      }
      // `--install` / `--no-install` are accepted no-ops. The scaffolder
      // never installs (it prints the install command in the next-steps), but users
      // pass these out of habit from create-vite / create-next-app — erroring
      // on them (as a phantom `install` feature) is hostile. `--no-install`
      // already describes the actual behavior.
      if (key === 'install' || key === 'no-install') continue
      if (key.startsWith('no-') && key.length > 3 && key !== 'no-lint' && key !== 'no-typed-routes') {
        const feat = key.slice(3)
        if (!FEATURE_KEYS.has(feat)) {
          throw new Error(
            `Unknown feature in --no-${feat}. Known features: ${[...FEATURE_KEYS].sort().join(', ')}.`,
          )
        }
        out.withoutFeatures.add(feat)
        continue
      }

      switch (key) {
        case 'help':
        case 'h':
          out.help = true
          break
        case 'yes':
          out.yes = true
          break
        case 'lint':
          out.lint = true
          break
        case 'no-lint':
          out.lint = false
          break
        case 'typed-routes':
          out.typedRoutes = true
          break
        case 'no-typed-routes':
          out.typedRoutes = false
          break
        case 'preset':
          out.preset = pickEnum(consumeValue(), PRESET_VALUES, '--preset')
          break
        case 'template':
          out.template = pickEnum(consumeValue(), TEMPLATE_VALUES, '--template')
          break
        case 'adapter':
          out.adapter = pickEnum(consumeValue(), ADAPTER_VALUES, '--adapter')
          break
        case 'mode':
          out.mode = pickEnum(consumeValue(), MODE_VALUES, '--mode')
          break
        case 'features':
          out.features = parseCsv(consumeValue())
          break
        case 'integrations':
          out.integrations = parseEnumCsv(
            consumeValue(),
            INTEGRATION_VALUES,
            '--integrations',
          )
          break
        case 'ai':
          out.ai = parseEnumCsv(consumeValue(), AI_VALUES, '--ai')
          break
        case 'compat':
          out.compat = pickEnum(consumeValue(), COMPAT_VALUES, '--compat')
          break
        case 'pm':
          // `--pm` universally means PACKAGE MANAGER; it used to alias
          // `--packages` (the import strategy), so `--pm bun` failed with a
          // meta|individual enum error. The package manager is whichever one
          // ran `create` — there is nothing to select.
          throw new Error(
            '--pm is not a flag: the package manager is the one that ran `create` (npm/bun/pnpm/yarn create …). ' +
              'For the import strategy use --packages meta|individual.',
          )
        case 'package-strategy':
          throw new Error('--package-strategy is not a flag: use --packages meta|individual.')
        case 'packages':
          out.packageStrategy = pickEnum(
            consumeValue(),
            PKG_STRATEGY_VALUES,
            '--packages',
          )
          break
        default:
          throw new Error(`Unknown flag: ${a}. Run with --help for usage.`)
      }
      continue
    }

    // Positional: first non-flag is the project name. Subsequent positionals
    // are an error — keep the surface obvious.
    if (out.name === undefined) {
      out.name = a
    } else {
      throw new Error(`Unexpected extra positional argument: ${a}`)
    }
  }

  return out
}

function parseCsv(raw: string | undefined): string[] | undefined {
  if (raw === undefined) return undefined
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseEnumCsv<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  flag: string,
): T[] | undefined {
  const parts = parseCsv(raw)
  if (parts === undefined) return undefined
  for (const p of parts) {
    if (!(allowed as readonly string[]).includes(p)) {
      throw new Error(
        `Invalid value "${p}" for ${flag}. Expected one of: ${allowed.join(', ')}.`,
      )
    }
  }

  return parts as T[]
}

function pickEnum<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
  flag: string,
): T | undefined {
  if (raw === undefined) return undefined
  if (!(allowed as readonly string[]).includes(raw)) {
    throw new Error(
      `Invalid value "${raw}" for ${flag}. Expected one of: ${allowed.join(', ')}.`,
    )
  }

  return raw as T
}

/**
 * The command to show wherever a text names one. It uses the npm package name:
 * `create-zero` and `create-pyreon-app` are bin names, which work only where the
 * package is installed.
 */
export const COMMAND = 'bun create @pyreon/zero'

export function helpText(): string {
  return `Usage: ${COMMAND} [name] [flags]
       npm create @pyreon/zero@latest [name] -- [flags]

Scaffold a new Pyreon Zero project.

Templates:
  --template <id>          app | blog | dashboard | monorepo

Deployment:
  --adapter <id>           vercel | cloudflare | netlify | node | bun | static

Rendering:
  --mode <id>              ssr-stream | ssr-string | ssg | spa | isr

Features:
  --preset <id>            minimal | standard | dashboard | full
                           (composes with --with-<feat> / --no-<feat>)
  --features <csv>         store,query,forms,table,virtual,i18n,charts,…
                           (explicit list — overrides --preset entirely)
  --with-<feature>         atomic add — e.g. --with-store --with-i18n
  --no-<feature>           atomic remove — e.g. --no-forms
  --integrations <csv>     supabase,email (each needs an account; leave it out for neither)
  --ai <csv>               mcp,claude,cursor,copilot,agents

Other:
  --compat <id>            none | react | vue | solid | preact
  --packages <id>          meta | individual
  --lint / --no-lint       toggle @pyreon/lint
  --typed-routes / --no-typed-routes
                           toggle typed routes (<Link to> autocomplete; default on)
  --yes                    skip prompts, accept defaults
  --help, -h               show this help

Examples:
  ${COMMAND} my-app
  ${COMMAND} my-app --preset dashboard --with-i18n --yes
  ${COMMAND} my-app --template dashboard --adapter vercel --integrations supabase,email --yes
  ${COMMAND} my-blog --template blog --adapter cloudflare --yes
  ${COMMAND} my-monorepo --template monorepo --preset standard --yes
`
}
