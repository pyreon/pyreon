#!/usr/bin/env node
/**
 * @pyreon/mcp — Model Context Protocol server for Pyreon
 *
 * Exposes tools that AI coding assistants (Claude Code, Cursor, etc.) can use
 * to generate, validate, and migrate Pyreon code.
 *
 * Tools:
 *   mcp_overview              — Discoverability map: every tool's "when to use" + example, in one call
 *   get_api                   — Look up any Pyreon API: signature, usage, common mistakes
 *   validate                  — Check a code snippet for Pyreon anti-patterns
 *   explain_reactivity        — The compiler's per-expression reactivity verdict (live / baked-static / footgun) for a snippet
 *   migrate_react             — Convert React code to idiomatic Pyreon
 *   migrate_pyreon            — Auto-fix the mechanically-safe Pyreon footguns (sig(v)→sig.set(v), <For key>→<For by>, drop redundant casts)
 *   diagnose                  — Parse an error message into structured fix information
 *   explain_error             — Assemble a failure dossier from a full error report (incl. reactiveTrace)
 *   get_routes                — List all routes in the current project
 *   get_components            — List all components with their props and signals
 *   get_content_collection    — Enumerate @pyreon/zero-content collections (or one by name)
 *   get_content_entry         — Fetch a single content entry's frontmatter + heading outline
 *   get_browser_smoke_status  — Report which browser-categorized packages have smoke coverage
 *   get_pattern               — Fetch a "how do I do X" pattern body from docs/patterns/
 *   get_anti_patterns         — Browse the anti-patterns catalog, optionally filtered by category
 *   get_changelog             — Recent release notes for a @pyreon/* package, parsed from CHANGELOG.md
 *   audit_test_environment    — Scan test files for mock-vnode patterns (PR #197 bug class)
 *   audit_islands             — Project-wide islands audit (5 cross-file foot-guns)
 *   get_atlas_catalog         — The verified component catalog `atlas scan` derives from source
 *   get_atlas_component       — One component's exact props, allowed values and scenarios
 *   get_dependency_fabric     — The workspace dependency graph `loom scan` produces: cycles, blast radius, findings
 *   get_api_client            — The generated API client (`lathe generate`): every operation + model, with its symbols
 *   get_api_operation         — One generated operation's typed signature, the models it uses, and example calls
 *   explain_api_diff          — The client-contract diff between two specs / surfaces, breaking first, with what to check
 *
 * Usage:
 *   bunx @pyreon/mcp          # stdio transport (for IDE integration)
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  detectPyreonPatterns,
  detectReactPatterns,
  diagnoseError,
  migratePyreonCode,
  migrateReactCode,
} from '@pyreon/compiler/analyze'
import {
  type AuditRisk,
  auditIslands,
  auditTestEnvironment,
  formatIslandAudit,
  formatTestAudit,
} from '@pyreon/compiler/audits'
import { isBuildOutput } from '@pyreon/compiler/build-output'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { isAbsolute, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { detectNative, NATIVE_CHECKS_SKIPPED_NOTE } from './native-detect'
import {
  MISSING_REPORT_MESSAGE,
  loadReport,
  renderFabricOverview,
  renderPackageFabric,
} from './loom'
import {
  loadCatalog,
  MISSING_CATALOG_MESSAGE,
  renderCatalogIndex,
  renderComponent,
} from './atlas'
import {
  loadSurfaces,
  MISSING_SURFACE_MESSAGE,
  renderClientIndex,
  renderDiffExplanation,
  renderOperation,
} from './lathe'
import { gitShowArgs, parseGitRevSpec, resolveInsideProject } from './tool-input'
import packageJson from '../package.json' with { type: 'json' }
import {
  ANTI_PATTERN_CATEGORIES,
  type AntiPatternCategory,
  formatAntiPatterns,
  formatAntiPatternsIndex,
  loadAntiPatternsDoc,
  parseAntiPatterns,
} from './anti-patterns'
import { API_REFERENCE } from './api-reference'
import { buildApiLookup, normalizeApiPackage } from './api-lookup'
import { buildErrorDossier, parseErrorReport } from './explain-error'
import { explainReactivity } from './explain-reactivity'
import {
  findChangelog,
  formatChangelog,
  formatChangelogIndex,
  loadChangelogRegistryWithFallback,
  suggestChangelogs,
} from './changelog'
import {
  getContentCollection,
  getContentCollections,
  getContentEntry,
} from './content'
import {
  findPattern,
  formatPatternBody,
  formatPatternIndex,
  loadPatternRegistryWithFallback,
  suggestPatterns,
} from './patterns'
import { enrichDiagnosis, formatEnrichedDiagnosis } from './diagnose-enrich'
import { AS_SNIPPET, describeUnreadable, fenceNote, prepareSnippet } from './snippet-input'
import { generateContext, type ProjectContext } from './project-scanner'
import { renderMcpInstructions } from '@pyreon/ai-guidance'

// ═══════════════════════════════════════════════════════════════════════════════
// Server setup — exported as a factory so tests can stand up a server with an
// in-memory transport instead of stdio.
// ═══════════════════════════════════════════════════════════════════════════════

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] }
}

function relativeToCwd(abs: string, cwd: string): string {
  const rel = relative(cwd, abs)
  return rel.startsWith('..') ? abs : rel
}

export function createServer(): McpServer {
  const server = new McpServer(
    { name: 'pyreon', version: packageJson.version },
    // Sent once per session: the core rules plus which tool to reach for. The
    // text is `@pyreon/ai-guidance`'s — the same source as the AGENTS.md /
    // CLAUDE.md files `create-zero` and `create-multiplatform` scaffold.
    { instructions: renderMcpInstructions() },
  )

  // Project context cache is per-server-instance so the test server and the
  // prod server do not share state.
  let cachedContext: ProjectContext | null = null
  let contextCwd = process.cwd()

  const apiLookup = buildApiLookup(API_REFERENCE)

  function getContext(): ProjectContext {
    if (!cachedContext || contextCwd !== process.cwd()) {
      contextCwd = process.cwd()
      cachedContext = generateContext(contextCwd)
    }

    return cachedContext
  }

  // Every tool only reads (the project, git, the bundled docs) and answers in
  // text: nothing is written and nothing leaves the machine. Descriptions are
  // written for an assistant choosing WHICH tool to call, and kept short —
  // `tools/list` is paid on every session (`token-budget.test.ts`).
  // `tool-descriptions.test.ts` fails if a tool or an input lacks one.
  // `idempotentHint` is left out: it only means something for a tool that is
  // NOT read-only (MCP spec), and costs tokens on every tool.
  const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const
  const SNIPPET = (what: string) => z.string().describe(`${what}; a wrapping markdown fence is stripped.`)
  const SNIPPET_FILENAME = (fallback: string) =>
    z.string().optional().describe(`Its file name; picks the parser. Default ${fallback}.`)

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_api
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
  'get_api',
  {
    title: 'Look up a Pyreon API',
    description:
      'Signature, usage example, notes and common mistakes of one exported @pyreon/* symbol, from the reference generated out of the package manifests. Call it before using an API you are not sure of instead of guessing. An unknown symbol returns near matches.',
    inputSchema: {
      package: z.string().describe('Package name without the @pyreon/ scope, e.g. "router", "core", "query".'),
      symbol: z.string().describe('Exported symbol, e.g. "useLoaderData".'),
    },
    annotations: READ_ONLY,
  },
  async ({ package: pkg, symbol }) => {
    const found = apiLookup.find(pkg, symbol)

    if (!found) {
      const suggestions = apiLookup.suggest(pkg, symbol)

      return textResult(
        `Symbol '${symbol}' not found in @pyreon/${normalizeApiPackage(pkg)}.\n\n${
          suggestions.length > 0
            ? `Did you mean one of these?\n${suggestions.map((s) => `  - ${s}`).join('\n')}`
            : 'No similar symbols found.'
        }`,
      )
    }

    const entry = found.entry
    // A combined entry (`router/notFound / NotFoundBoundary`) is titled with
    // everything it documents, so the reader knows why the others appear. The
    // package comes from the entry, not the request (`@pyreon/router` printed
    // `@pyreon/@pyreon/router`).
    const slash = found.key.indexOf('/')
    const entryPkg = found.key.slice(0, slash)
    const title = found.key.slice(slash + 1)

    return textResult(
      `## @pyreon/${entryPkg} — ${title}\n\n**Signature:**\n\`\`\`typescript\n${entry.signature}\n\`\`\`\n\n**Usage:**\n\`\`\`typescript\n${entry.example}\n\`\`\`\n\n${entry.notes ? `**Notes:** ${entry.notes}\n\n` : ''}${entry.mistakes ? `**Common mistakes:**\n${entry.mistakes}\n` : ''}`,
    )
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: validate
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'validate',
  {
    title: 'Check Pyreon code for mistakes',
    description:
      'Static check for Pyreon misuse (destructured props, early returns, sig(v) as a write, <For> without by, …), React habits and, with @pyreon/primitives imports, native-build hazards. Run it on every component you write or change. Returns issues with line and fix, or a pass; no type-check.',
    inputSchema: { code: SNIPPET('Code to check'), filename: SNIPPET_FILENAME('snippet.tsx') },
    annotations: READ_ONLY,
  },
  async ({ code, filename }) => {
    // Run both detectors. The React detector flags "coming from React"
    // mistakes (useState, className, .value writes) — relevant when the
    // code has not yet committed to Pyreon. The Pyreon detector flags
    // "using Pyreon wrong" mistakes (missing <For by>, destructured
    // props, typeof-process dev gates) — relevant once the imports are
    // Pyreon. A single snippet may trigger both sets, so we merge.
    const fname = filename ?? 'snippet.tsx'
    // Input the parser cannot read never gets a verdict: empty input, a
    // non-JS/TS file, markdown, or a syntax error. A single surrounding
    // markdown fence is stripped (see `snippet-input.ts`).
    const prepared = prepareSnippet(code, fname)
    if (prepared.kind === 'empty' || prepared.kind === 'unsupported' || prepared.kind === 'markdown') {
      return textResult(describeUnreadable(prepared, fname, 'validated'))
    }
    const source = prepared.code
    const note = fenceNote(prepared.fence)
    const reactDiags = detectReactPatterns(source, fname)
    const pyreonDiags = detectPyreonPatterns(source, fname, AS_SNIPPET)
    // Native (multiplatform) hazards — only fire for snippets that import
    // `@pyreon/primitives` (the multiplatform signal), so a pure-web snippet
    // never false-positives. Catches code that compiles for web but silently
    // breaks the PMTC native build (web-only imports, dropped interface/enum/
    // class). The AI's per-keystroke one-shot feedback loop, complementing
    // `pyreon doctor --only native-audit`.
    const { diags: nativeDiags, skipped: nativeSkipped } = await detectNative(source, fname)
    const nativeNote = nativeSkipped ? `\n\n${NATIVE_CHECKS_SKIPPED_NOTE}` : ''
    // A syntax error is the verdict. Detectors that still found something in
    // the part that parsed are listed under it, never as a pass.
    const syntaxVerdict =
      prepared.kind === 'syntax-error' ? describeUnreadable(prepared, fname, 'fully validated') : null

    if (reactDiags.length === 0 && pyreonDiags.length === 0 && nativeDiags.length === 0) {
      return textResult(
        syntaxVerdict !== null
          ? `${syntaxVerdict}${note}`
          : `✓ No issues found. The code follows Pyreon patterns correctly.${nativeNote}${note}`,
      )
    }

    type Diag = {
      code: string
      message: string
      line: number
      column: number
      current: string
      suggested: string
      fixable: boolean
    }
    const merged: Diag[] = [...reactDiags, ...pyreonDiags, ...nativeDiags]
    merged.sort((a, b) => a.line - b.line || a.column - b.column)

    // The detectors' column is 0-based; the text gives the 1-based column an
    // editor shows, beside the line (it used to drop the column entirely).
    const issueText = merged
      .map(
        (d, i) =>
          `${i + 1}. **${d.code}** (line ${d.line}, column ${d.column + 1})\n   ${d.message}\n   Current: \`${d.current}\`\n   Fix: \`${d.suggested}\`\n   Auto-fixable: ${d.fixable ? 'yes' : 'no'}`,
      )
      .join('\n\n')

    const found = `${merged.length} issue${merged.length === 1 ? '' : 's'}`

    return textResult(
      syntaxVerdict !== null
        ? `${syntaxVerdict}\n\nIn the part that did parse, the detectors found ${found}:\n\n${issueText}${nativeNote}${note}`
        : `Found ${found}:\n\n${issueText}${nativeNote}${note}`,
    )
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: explain_reactivity
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'explain_reactivity',
  {
    title: 'Show what the compiler makes reactive',
    description:
      "The compiler's verdict on every JSX expression in a snippet — live (updates when its signals change), static (read once at mount) or hoisted — plus the reactivity footguns validate reports. Use it when unsure whether a value will update; use validate for a plain pass/fail.",
    inputSchema: { code: SNIPPET('Code to analyse'), filename: SNIPPET_FILENAME('snippet.tsx') },
    annotations: READ_ONLY,
  },
  async ({ code, filename }) => {
    // The compiler ALREADY decides, per expression, whether code is reactive
    // while emitting codegen. `explainReactivity` surfaces that ground truth:
    // every JSX expression classified live / baked-static / hoisted, merged with
    // the `detectPyreonPatterns` footguns. Feeding this to an AI agent BEFORE
    // it commits means it sees the compiler's verdict — it cannot ship a
    // stale-closure / destructured-props / static-when-meant-reactive bug
    // without the map showing it. `validate` reports bugs; this reports the map.
    const fname = filename ?? 'snippet.tsx'
    // No map for input the parser cannot read: a recovering parse of broken
    // code would show a map of whatever survived, which reads as the answer.
    const prepared = prepareSnippet(code, fname)
    if (prepared.kind !== 'ok') return textResult(describeUnreadable(prepared, fname, 'analysed'))

    return textResult(`${explainReactivity(prepared.code, fname).text}${fenceNote(prepared.fence)}`)
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: migrate_react
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'migrate_react',
  {
    title: 'Convert React code to Pyreon',
    description:
      'Rewrites React code as idiomatic Pyreon (useState→signal, useEffect→effect, className→class, …) and lists what still needs a manual fix, re-checked with the validate detectors. Returns the migrated code as text; nothing is written to disk.',
    inputSchema: { code: SNIPPET('React source to convert'), filename: SNIPPET_FILENAME('component.tsx') },
    annotations: READ_ONLY,
  },
  async ({ code, filename }) => {
    const fname = filename ?? 'component.tsx'
    // A codemod over a recovering parse of broken code rewrites a mangled tree:
    // refuse instead (a single surrounding fence is stripped first).
    const prepared = prepareSnippet(code, fname)
    if (prepared.kind !== 'ok') return textResult(describeUnreadable(prepared, fname, 'migrated'))
    const note = fenceNote(prepared.fence)
    const result = migrateReactCode(prepared.code, fname)

    const changeList = result.changes.map((c) => `- Line ${c.line}: ${c.description}`).join('\n')

    // What still needs a hand: the patterns the migrator left unconverted
    // (with its reason), plus whatever both `validate` detector sets still
    // find in the OUTPUT. Every line number refers to the migrated code.
    const manual = result.manual.map((n) => ({
      line: n.line,
      text: `- Line ${n.line}: ${n.message}\n  Suggested: \`${n.suggested}\``,
    }))
    const leftover = [
      ...detectReactPatterns(result.code, fname),
      ...detectPyreonPatterns(result.code, fname),
    ].map((d) => ({
      line: d.line,
      text: `- Line ${d.line} [${d.code}]: ${d.message}\n  Suggested: \`${d.suggested}\``,
    }))
    const remaining = [...manual, ...leftover].sort((a, b) => a.line - b.line).map((r) => r.text)
    const manualText =
      remaining.length > 0
        ? `\n\n**Remaining issues (manual fix needed):**\n${remaining.join('\n')}`
        : ''

    return textResult(
      `## Migrated Code\n\n\`\`\`tsx\n${result.code}\n\`\`\`\n\n**Changes applied (${result.changes.length}):**\n${changeList || 'No changes needed.'}${manualText}${note}`,
    )
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: migrate_pyreon
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'migrate_pyreon',
  {
    title: 'Auto-fix Pyreon mistakes',
    description:
      'Applies the mechanically safe fixes (sig(v)→sig.set(v), <For key>→<For by>, redundant `as unknown as VNodeChild` casts) and lists every other detected footgun for a manual fix. Returns the code as text; running it twice changes nothing more.',
    inputSchema: { code: SNIPPET('Pyreon source to fix'), filename: SNIPPET_FILENAME('component.tsx') },
    annotations: READ_ONLY,
  },
  async ({ code, filename }) => {
    // The Pyreon → correct-Pyreon codemod (parallel to `migrate_react`). It
    // auto-fixes only the mechanically-safe footguns — `sig(v)` → `sig.set(v)`,
    // `<For key>` → `<For by>`, and dropping `as unknown as VNodeChild` — and
    // returns every OTHER detected footgun (props-destructured, on-click-
    // undefined, …) as a manual-fix list. Span-based + idempotent, so an agent
    // can apply the result verbatim.
    const fname = filename ?? 'component.tsx'
    const prepared = prepareSnippet(code, fname)
    if (prepared.kind !== 'ok') return textResult(describeUnreadable(prepared, fname, 'migrated'))
    const result = migratePyreonCode(prepared.code, fname, AS_SNIPPET)

    const changeList = result.changes
      .map((c) => `- Line ${c.line}: ${c.description} (${c.code})`)
      .join('\n')

    const manualText =
      result.remaining.length > 0
        ? `\n\n**Remaining footguns (manual fix needed):**\n${result.remaining
            .map((d) => `- Line ${d.line}: **${d.code}** — ${d.message}`)
            .join('\n')}`
        : ''

    return textResult(
      `## Migrated Code\n\n\`\`\`tsx\n${result.code}\n\`\`\`\n\n**Auto-fixes applied (${result.changes.length}):**\n${
        changeList || 'No mechanical fixes needed.'
      }${manualText}${fenceNote(prepared.fence)}`,
    )
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: diagnose
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'diagnose',
  {
    title: 'Explain a Pyreon error',
    description:
      "Matches an error message or stack against Pyreon's error catalog and returns the cause and fix; with the failing component's source it also runs the static detectors on it. For a full ErrorContext report with a reactive trace, explain_error gives a richer dossier.",
    annotations: READ_ONLY,
    inputSchema: {
      error: z.string().describe('The error message or stack trace.'),
      componentSource: z
        .string()
        .optional()
        .describe('Source of the failing component; enables the static detectors.'),
      filename: z.string().optional().describe('File name of componentSource, for path-sensitive detectors.'),
      reactiveTrace: z
        .array(
          z.object({
            name: z.string().optional(),
            prev: z.string(),
            next: z.string(),
            timestamp: z.number(),
          }),
        )
        .optional()
        .describe('ErrorContext.reactiveTrace from @pyreon/core: the signal writes that led up to the error.'),
      phase: z.string().optional().describe('Lifecycle phase: setup, render, mount, unmount or effect.'),
    },
  },
  async ({ error, componentSource, filename, reactiveTrace, phase }) => {
    // Anti-pattern catalog is the bridge from a detector hit to its
    // prose explanation. Loaded once per call; `[]` when the rules dir
    // isn't reachable (consumer project) — enrichment degrades, the v1
    // base diagnosis is unaffected.
    const doc = loadAntiPatternsDoc()
    const antiPatterns = doc ? parseAntiPatterns(doc) : []

    const enriched = enrichDiagnosis(
      { error, componentSource, filename, reactiveTrace, phase },
      { diagnoseError, detectPyreonPatterns, antiPatterns },
    )

    return textResult(formatEnrichedDiagnosis({ error }, enriched))
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: explain_error
// ═══════════════════════════════════════════════════════════════════════════════
//
// The rich-context sibling of `diagnose`. `diagnose` matches an error
// STRING against known footguns. `explain_error` takes a full
// `ErrorContext`-shaped report — crucially including the `reactiveTrace`
// (the causal SEQUENCE of signal writes from @pyreon/core, shipped in
// the reactive-trace PR) — and assembles a structured failure dossier:
// reactive run-up + heuristic findings, optional static detection on the
// component source, correlated anti-pattern catalogue entries.
//
// This server ASSEMBLES; the consuming agent reasons; the human gates
// any patch (the tool only ever returns text — no mutation, no LLM
// dependency, no autonomy). It is the sound, distinctive core of
// "AI-native self-healing" — self-EXPLAINING, not autonomous-repairing.

server.registerTool(
  'explain_error',
  {
    title: 'Build a failure dossier from an error report',
    description:
      'From a full error report (JSON of a @pyreon/core ErrorContext, captured in dev with registerErrorHandler): the signal writes that led to the error, heuristic findings, detector hits on the component source and matching anti-pattern entries. For a bare message, diagnose is enough.',
    annotations: READ_ONLY,
    inputSchema: {
      /**
       * JSON of an `ErrorContext`-shaped report. Minimal shape:
       * `{ "error": "msg" | { message, name, stack }, "phase"?,
       *    "component"?, "props"?, "reactiveTrace"?: [{name,prev,next,timestamp}] }`.
       * The `reactiveTrace` is the high-signal field — capture it via
       * `registerErrorHandler(ctx => …)` in dev (it is `undefined` in prod
       * by design).
       */
      report: z
        .string()
        .describe('JSON with at least `error` (a string or {message, name, stack}); optional phase, component, props, reactiveTrace.'),
      /** Optional raw source of the failing component — enables static anti-pattern detection. */
      componentSource: z.string().optional().describe('Source of the failing component; enables the static detectors.'),
    },
  },
  async ({ report, componentSource }) => {
    const parsed = parseErrorReport(report)
    if (!parsed) {
      return textResult(
        'Could not parse the error report. Pass a JSON object with at least an `error` field, e.g.:\n\n```json\n{\n  "error": { "message": "Cannot read properties of null (reading \'name\')", "name": "TypeError" },\n  "phase": "render",\n  "component": "UserCard",\n  "reactiveTrace": [\n    { "name": "user", "prev": "User {id, …}", "next": "null", "timestamp": 1234.5 }\n  ]\n}\n```\n\nCapture this in dev via `registerErrorHandler(ctx => sendToTool(JSON.stringify(ctx)))` — `ctx.reactiveTrace` is the high-signal field.',
      )
    }
    // Reuse the same catalogue loader the `get_anti_patterns` tool uses
    // so finding→catalogue correlation works in the monorepo. Degrades
    // gracefully (no correlation section) when the rules file is absent
    // (consumer project) — the dossier is still fully useful without it.
    const doc = loadAntiPatternsDoc()
    const antiPatterns = doc ? parseAntiPatterns(doc) : undefined
    const dossierOpts: Parameters<typeof buildErrorDossier>[1] = {}
    if (componentSource !== undefined) dossierOpts.componentSource = componentSource
    if (antiPatterns !== undefined) dossierOpts.antiPatterns = antiPatterns

    return textResult(buildErrorDossier(parsed, dossierOpts))
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: get_routes
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'get_routes',
  {
    title: "List the project's routes",
    description:
      'Routes of the project in the current directory — file-based (src/routes) or a createRouter routes array — with params and whether each has a loader, guard or name. Use it to find which file serves a URL.',
    annotations: READ_ONLY,
  },
  async () => {
  const ctx = getContext()

  if (ctx.routes.length === 0) {
    return textResult(
      'No routes detected. Routes are defined via createRouter() or a routes array.',
    )
  }

  const routeTable = ctx.routes
    .map((r) => {
      const flags = [
        r.hasLoader ? 'loader' : '',
        r.hasGuard ? 'guard' : '',
        r.params.length > 0 ? `params: ${r.params.join(', ')}` : '',
        r.name ? `name: "${r.name}"` : '',
      ]
        .filter(Boolean)
        .join(', ')

      return `  ${r.path}${flags ? ` (${flags})` : ''}`
    })
    .join('\n')

  return textResult(`**Routes (${ctx.routes.length}):**\n\n${routeTable}`)
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: get_components
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'get_components',
  {
    title: "List the project's components",
    description:
      'Components found in the current project, each with its file, its props and the signals it creates. Use it to find an existing component before writing a new one.',
    annotations: READ_ONLY,
  },
  async () => {
  const ctx = getContext()

  if (ctx.components.length === 0) {
    return textResult('No components detected.')
  }

  const compList = ctx.components
    .map((c) => {
      const details = [
        c.props.length > 0 ? `props: { ${c.props.join(', ')} }` : '',
        c.hasSignals ? `signals: [${c.signalNames.join(', ')}]` : '',
      ]
        .filter(Boolean)
        .join(', ')

      return `  ${c.name} — ${c.file}${details ? `\n    ${details}` : ''}`
    })
    .join('\n')

  return textResult(`**Components (${ctx.components.length}):**\n\n${compList}`)
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: get_content_collection
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'get_content_collection',
  {
    title: 'List content collections',
    description:
      "The project's @pyreon/zero-content collections, or one collection's entries (slug, title, file) when name is given. Needs a content.config.{ts,mts,js,mjs}.",
    inputSchema: { name: z.string().optional().describe('Collection name. Omit to list every collection.') },
    annotations: READ_ONLY,
  },
  async ({ name }) => {
    const cwd = process.cwd()
    if (name) {
      const collection = getContentCollection(cwd, name)
      if (!collection) {
        const all = getContentCollections(cwd)
        if (all.length === 0) {
          return textResult(
            'No `content.config.{ts,mts,js,mjs}` found in this project. ' +
              '`get_content_collection` works with `@pyreon/zero-content`-shaped apps.',
          )
        }
        const names = all.map((c) => c.name).join(', ')

        return textResult(
          `Collection \`${name}\` not found. Known collections: ${names}`,
        )
      }
      const header = `# Collection: \`${collection.name}\` (${collection.type})`
      const meta = [
        `- **Config**: \`${relativeToCwd(collection.configPath, cwd)}\``,
        `- **Content dir**: \`${relativeToCwd(collection.contentDir, cwd)}\``,
        `- **Entries**: ${collection.entries.length}`,
      ].join('\n')
      const rows = collection.entries
        .map(
          (e) =>
            `- \`${e.slug || '(index)'}\` — ${e.title ?? '*(missing title)*'} (\`${e.relPath}\`)`,
        )
        .join('\n')

      return textResult(
        `${header}\n\n${meta}\n\n## Entries\n\n${rows || '*(no markdown entries found)*'}`,
      )
    }
    // No name → list all collections.
    const all = getContentCollections(cwd)
    if (all.length === 0) {
      return textResult(
        'No `content.config.{ts,mts,js,mjs}` found in this project. ' +
          '`get_content_collection` works with `@pyreon/zero-content`-shaped apps.',
      )
    }
    const rows = all
      .map(
        (c) =>
          `- \`${c.name}\` (${c.type}) — ${c.entries.length} entr${c.entries.length === 1 ? 'y' : 'ies'} at \`${relativeToCwd(c.contentDir, cwd)}\``,
      )
      .join('\n')

    return textResult(`# Content collections (${all.length})\n\n${rows}`)
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: get_content_entry
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'get_content_entry',
  {
    title: 'Read one content entry',
    description:
      "One content entry's frontmatter and heading outline (not its body), or the nearest slugs when it does not exist.",
    inputSchema: {
      collection: z.string().describe('Collection name, as get_content_collection lists it.'),
      slug: z.string().describe('Entry slug, as get_content_collection lists it.'),
    },
    annotations: READ_ONLY,
  },
  async ({ collection, slug }) => {
    const cwd = process.cwd()
    const entry = getContentEntry(cwd, collection, slug)
    if (!entry) {
      const c = getContentCollection(cwd, collection)
      if (!c) {
        const all = getContentCollections(cwd)
        if (all.length === 0) {
          return textResult(
            'No `content.config.{ts,mts,js,mjs}` found in this project.',
          )
        }
        const names = all.map((cc) => cc.name).join(', ')

        return textResult(
          `Collection \`${collection}\` not found. Known collections: ${names}`,
        )
      }
      const close = c.entries
        .filter((e) => e.slug.includes(slug) || slug.includes(e.slug))
        .slice(0, 5)
        .map((e) => `  - \`${e.slug}\``)
        .join('\n')

      return textResult(
        `Entry \`${collection}/${slug}\` not found.${
          close ? `\n\nNearest matches:\n${close}` : ''
        }`,
      )
    }
    const headings = entry.headings
      .map((h) => `${'  '.repeat(Math.max(0, h.level - 1))}- ${h.text}`)
      .join('\n')
    const fmRows = Object.entries(entry.frontmatter)
      .map(([k, v]) => `- **${k}**: ${v}`)
      .join('\n')

    return textResult(
      [
        `# \`${collection}/${entry.slug || '(index)'}\``,
        '',
        `- **Path**: \`${entry.relPath}\``,
        `- **Title**: ${entry.title ?? '*(missing)*'}`,
        `- **Bytes**: ${entry.bytes}`,
        '',
        '## Frontmatter',
        '',
        fmRows || '*(none)*',
        '',
        '## Heading outline',
        '',
        headings || '*(no headings)*',
      ].join('\n'),
    )
  },
)

// ═══════════════════════════════════════════════════════════════════════════════
// Tool: get_browser_smoke_status
// ═══════════════════════════════════════════════════════════════════════════════

server.registerTool(
  'get_browser_smoke_status',
  {
    title: 'Browser-test coverage (Pyreon monorepo)',
    description:
      'For the Pyreon monorepo itself: which packages listed in .agents/rules/browser-packages.json have a *.browser.test.* file. In any other project it returns a notice.',
    annotations: READ_ONLY,
  },
  async () => {
    // Walks the current project, reports which browser-categorized
    // packages have at least one `*.browser.test.{ts,tsx}` file.
    // Mirrors `pyreon/require-browser-smoke-test` / the CI script so an
    // AI agent can check coverage before editing without running lint.
    const fs = await import('node:fs')
    const path = await import('node:path')

    const cwd = process.cwd()

    // Discover the browser-packages list by walking up from cwd.
    let browserPackages: string[] = []
    {
      let dir = cwd
      for (let i = 0; i < 30; i++) {
        const candidate = path.join(dir, '.agents', 'rules', 'browser-packages.json')
        if (fs.existsSync(candidate)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
              packages?: unknown
            }
            if (Array.isArray(parsed.packages)) {
              browserPackages = parsed.packages.filter((p): p is string => typeof p === 'string')
            }
          } catch {
            // fall through to empty list
          }
          break
        }
        const parent = path.dirname(dir)
        if (parent === dir) break
        dir = parent
      }
    }

    if (browserPackages.length === 0) {
      return textResult(
        'No `.agents/rules/browser-packages.json` found in the current project. ' +
          'This tool reports browser-smoke coverage for Pyreon monorepos that ship ' +
          'the single-source-of-truth list. Consumer apps can still opt in via the ' +
          "lint rule's `additionalPackages` option.",
      )
    }

    function hasBrowserTest(dir: string): boolean {
      let entries: string[]
      try {
        entries = fs.readdirSync(dir)
      } catch {
        return false
      }
      for (const name of entries) {
        if (name.startsWith('.') || name === 'node_modules' || isBuildOutput(dir, name, entries)) continue
        const full = path.join(dir, name)
        let isDir = false
        try {
          isDir = fs.statSync(full).isDirectory()
        } catch {
          continue
        }
        if (isDir) {
          if (hasBrowserTest(full)) return true
          continue
        }
        if (/\.browser\.test\.(?:ts|tsx)$/.test(name)) return true
      }

      return false
    }

    // Find each browser-categorized package's directory by matching
    // package.json `name` under packages/*.
    const pkgDirs = new Map<string, string>() // name -> dir
    function walkPkgs(dir: string, depth = 0): void {
      if (depth > 4) return
      let entries: string[]
      try {
        entries = fs.readdirSync(dir)
      } catch {
        return
      }
      for (const name of entries) {
        if (name.startsWith('.') || name === 'node_modules') continue
        const full = path.join(dir, name)
        let isDir = false
        try {
          isDir = fs.statSync(full).isDirectory()
        } catch {
          continue
        }
        if (!isDir) continue
        const pkgJsonPath = path.join(full, 'package.json')
        if (fs.existsSync(pkgJsonPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as {
              name?: unknown
            }
            if (typeof parsed.name === 'string') {
              pkgDirs.set(parsed.name, full)
            }
          } catch {
            // ignore malformed package.json
          }
        } else {
          walkPkgs(full, depth + 1)
        }
      }
    }
    // Project root = cwd or the ancestor with browser-packages.json.
    walkPkgs(path.join(cwd, 'packages'))

    const covered: string[] = []
    const missing: string[] = []
    const unknown: string[] = []
    for (const name of browserPackages) {
      const dir = pkgDirs.get(name)
      if (!dir) {
        unknown.push(name)
        continue
      }
      if (hasBrowserTest(dir)) covered.push(name)
      else missing.push(name)
    }

    const parts: string[] = []
    parts.push(`**Browser smoke coverage** (${covered.length} / ${browserPackages.length}):`)
    parts.push('')
    if (covered.length > 0) {
      parts.push(`✓ Covered (${covered.length}):`)
      for (const n of covered) parts.push(`  - ${n}`)
      parts.push('')
    }
    if (missing.length > 0) {
      parts.push(`✗ Missing \`*.browser.test.*\` (${missing.length}):`)
      for (const n of missing) parts.push(`  - ${n}`)
      parts.push('')
      parts.push(
        'Add a `*.browser.test.{ts,tsx}` file under `src/` in each missing package. ' +
          'See `.agents/rules/test-environment-parity.md` for the setup recipe.',
      )
    }
    if (unknown.length > 0) {
      parts.push(`? Listed in browser-packages.json but not found in this repo (${unknown.length}):`)
      for (const n of unknown) parts.push(`  - ${n}`)
    }

    return textResult(parts.join('\n'))
  },
)

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_atlas_catalog — serves the verified component catalog
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_atlas_catalog',
    {
      title: 'List design-system components (atlas)',
      description:
        'The component catalog `atlas scan` generated for this project: every component with its props, tags and scenarios. Use it before using or changing a design-system component; when the catalog is missing it says how to generate it.',
      annotations: READ_ONLY,
      inputSchema: {
        tag: z
          .string()
          .optional()
          .describe('Only components carrying this tag. Omit for the whole catalog.'),
      },
    },
    async ({ tag }) => {
      // `atlas scan` generated this catalog and, until now, nothing served it —
      // an agent had no way to ask what components exist or what props they
      // take, and guessed instead.
      const loaded = loadCatalog(process.cwd())
      if (!loaded.ok) {
        return textResult(
          loaded.reason === 'missing'
            ? MISSING_CATALOG_MESSAGE
            : `Found a catalog but could not read it${loaded.detail ? `: ${loaded.detail}` : ''}. ` +
                'Re-run `atlas scan`.',
        )
      }

      return textResult(renderCatalogIndex(loaded.catalog, tag))
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_atlas_component — prescriptive usage for ONE component
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_atlas_component',
    {
      title: 'One design-system component (atlas)',
      description: "One atlas catalog component's exact props, allowed values and scenarios.",
      inputSchema: { name: z.string().describe('Component name exactly as it appears in the catalog.') },
      annotations: READ_ONLY,
    },
    async ({ name }) => {
      const loaded = loadCatalog(process.cwd())
      if (!loaded.ok) {
        return textResult(
          loaded.reason === 'missing'
            ? MISSING_CATALOG_MESSAGE
            : `Found a catalog but could not read it${loaded.detail ? `: ${loaded.detail}` : ''}. ` +
                'Re-run `atlas scan`.',
        )
      }

      return textResult(renderComponent(loaded.catalog, name))
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_dependency_fabric — the workspace graph `loom scan` produces
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_dependency_fabric',
    {
      title: 'Workspace dependency graph (loom)',
      description:
        "The workspace graph `loom scan` wrote (loom-report.json): its shape, cycles, findings and blast-radius ranking, or one package's dependents and dependencies. Use it before changing a shared package.",
      annotations: READ_ONLY,
      inputSchema: {
        package: z
          .string()
          .optional()
          .describe(
            'A workspace package name. Omit for the whole-fabric overview (shape, cycles, gating findings, blast-radius ranking).',
          ),
      },
    },
    async ({ package: pkgName }) => {
      // `loom scan` wrote this graph and nothing served it: an agent asked
      // "is it safe to change X?" had to infer from a package.json read.
      const loaded = loadReport(process.cwd())
      if (!loaded.ok) {
        return textResult(
          loaded.reason === 'missing'
            ? MISSING_REPORT_MESSAGE
            : `Found loom-report.json but could not read it${loaded.detail ? `: ${loaded.detail}` : ''}. Re-run \`loom scan\`.`,
        )
      }

      return textResult(
        pkgName
          ? renderPackageFabric(loaded.report, pkgName, loaded.ageDays)
          : renderFabricOverview(loaded.report, loaded.ageDays),
      )
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tools: get_api_client / get_api_operation / explain_api_diff — the
  // generated API client `lathe generate` wrote (its `api-surface.json`)
  // ═══════════════════════════════════════════════════════════════════════════════

  const surfaceFailure = (reason: 'missing' | 'unreadable', detail?: string) =>
    textResult(
      reason === 'missing' && detail === undefined
        ? MISSING_SURFACE_MESSAGE
        : `Could not read the generated client${detail ? `: ${detail}` : ''}.`,
    )

  server.registerTool(
    'get_api_client',
    {
      title: 'Generated API client index (lathe)',
      description:
        'Every operation and model of the API client `lathe generate` wrote (its api-surface.json), with the generated symbols to call. Use it instead of guessing hook or function names.',
      annotations: READ_ONLY,
      inputSchema: {
        search: z.string().optional().describe('Only operations whose id, path or summary contains this. Omit for everything.'),
        path: z
          .string()
          .optional()
          .describe('The generated directory or its api-surface.json. Omit to search under the current directory.'),
      },
    },
    async ({ search, path }) => {
      // `lathe generate` records every operation, model and generated symbol in
      // `api-surface.json`; an agent writing a call used to guess hook names.
      const loaded = loadSurfaces(process.cwd(), path)
      if (!loaded.ok) return surfaceFailure(loaded.reason, loaded.detail)
      return textResult(renderClientIndex(loaded.surfaces, search))
    },
  )

  server.registerTool(
    'get_api_operation',
    {
      title: 'One generated API operation (lathe)',
      description: "One generated operation's typed signature, the models it uses and example calls.",
      annotations: READ_ONLY,
      inputSchema: {
        operation: z.string().describe('The generated operation name (the endpoint export), e.g. `getPetById`.'),
        path: z
          .string()
          .optional()
          .describe('The generated directory or its api-surface.json. Omit to search under the current directory.'),
      },
    },
    async ({ operation, path }) => {
      const loaded = loadSurfaces(process.cwd(), path)
      if (!loaded.ok) return surfaceFailure(loaded.reason, loaded.detail)
      return textResult(renderOperation(loaded.surfaces, operation))
    },
  )

  server.registerTool(
    'explain_api_diff',
    {
      title: 'Explain an API contract change (lathe)',
      description:
        'The client-contract diff between two API specs or generated surfaces, breaking changes first, with what to check in calling code. Reads files or git revisions; changes nothing.',
      annotations: READ_ONLY,
      inputSchema: {
        before: z
          .string()
          .describe('The BEFORE side: a spec, an api-surface.json, or `<git-rev>:<path>` (e.g. `main:openapi.yaml`).'),
        after: z
          .string()
          .optional()
          .describe('The AFTER side, same forms. Omit to use the generated client found under the current directory.'),
      },
    },
    async ({ before, after }) => {
      const cwd = process.cwd()
      const read = (spec: string): string => {
        const abs = isAbsolute(spec) ? spec : resolve(cwd, spec)
        if (existsSync(abs)) return readFileSync(resolveInsideProject(cwd, spec), 'utf8')
        const rev = parseGitRevSpec(spec)
        if (rev) {
          const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
          const r = spawnSync('git', gitShowArgs(rev), { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
          if (r.status === 0) return r.stdout
          throw new Error(`[Pyreon] mcp: \`${rev.path}\` does not exist at git revision \`${rev.rev}\`.`)
        }
        throw new Error(`[Pyreon] mcp: \`${spec}\` does not exist. Pass a spec, an api-surface.json, or \`<git-rev>:<path>\`.`)
      }
      try {
        let afterPath = after
        if (afterPath === undefined) {
          const loaded = loadSurfaces(cwd)
          if (!loaded.ok) return surfaceFailure(loaded.reason, loaded.detail)
          if (loaded.surfaces.length > 1) {
            return textResult(
              `This project has ${loaded.surfaces.length} generated clients — pass \`after\`:\n${loaded.surfaces.map((l) => `- ${relative(cwd, l.path)}`).join('\n')}`,
            )
          }
          afterPath = (loaded.surfaces[0] as { path: string }).path
        }
        // Loaded lazily: the classifier is @pyreon/lathe's own, so this tool
        // and `lathe diff` / `lathe check` can never disagree about severity.
        const { contractDiff, readContractSide, renderContractDiff } = await import('@pyreon/lathe/core')
        const diff = contractDiff(
          readContractSide(read(before), before).surface,
          readContractSide(read(afterPath), afterPath).surface,
        )

        return textResult(renderDiffExplanation(renderContractDiff(diff, 'markdown'), diff.changes))
      } catch (err) {
        return textResult(`Could not compute the diff: ${(err as Error).message}`)
      }
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_pattern — serves docs/patterns/<name>.md
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_pattern',
    {
      title: 'How-to recipe from the Pyreon docs',
      description:
        "A 'how do I do X in Pyreon' pattern (data fetching, forms, keyed lists, event listeners, …) as its full markdown, or the list of patterns when no name is given.",
      inputSchema: { name: z.string().optional().describe('Pattern slug, e.g. "data-fetching". Omit to list them.') },
      annotations: READ_ONLY,
    },
    async ({ name }) => {
      const registry = loadPatternRegistryWithFallback()
      if (!name) return textResult(formatPatternIndex(registry))

      const pattern = findPattern(registry, name)
      if (pattern) return textResult(formatPatternBody(pattern))

      const suggestions = suggestPatterns(registry, name)
      const suggestText =
        suggestions.length > 0
          ? `Did you mean one of these?\n${suggestions.map((s) => `  - ${s}`).join('\n')}\n\nOr call get_pattern() with no arg to see the full list.`
          : 'Call get_pattern() with no arg to see available patterns.'

      return textResult(`Pattern "${name}" not found.\n\n${suggestText}`)
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_anti_patterns — parses .agents/rules/anti-patterns.md
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_anti_patterns',
    {
      title: 'Catalog of known Pyreon mistakes',
      description:
        'The anti-pattern catalog: a compact index by default, or the full text of one category or one entry. Use it for the background of something validate flagged, or before working in an unfamiliar area.',
      annotations: READ_ONLY,
      inputSchema: {
        // Derived from ANTI_PATTERN_CATEGORIES (the same map `parseAntiPatterns`
        // uses) rather than hand-listed — a hand-listed enum drifted silently:
        // it shipped with only 8 of the 15 real categories (missing islands,
        // ssr, ssg, bundling, build, ci, best-practices, library-api), so
        // `{ category: 'islands' }` failed zod validation for the catalog's
        // entire lifetime. See patterns-server.test.ts "accepts EVERY real
        // category (zod enum parity with ANTI_PATTERN_CATEGORIES)".
        category: z
          .enum([...ANTI_PATTERN_CATEGORIES, 'all'])
          .optional()
          .describe('Full bodies for one category. Omit for the compact index.'),
        name: z
          .string()
          .optional()
          .describe('Full body of the entry whose title contains this (case-insensitive).'),
        full: z
          .boolean()
          .optional()
          .describe('Entire catalog (many tens of thousands of tokens). Default is the compact index.'),
        page: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Index page (240 entries each). Default 1; the footer names the next.'),
      },
    },
    async ({ category, name, full, page }) => {
      const doc = loadAntiPatternsDoc()
      if (!doc) {
        return textResult(
          'Could not locate `.agents/rules/anti-patterns.md`. This tool reads the file from the Pyreon monorepo — running in a consumer project without the rules directory surfaces this miss. File issues against pyreon/pyreon if the file exists but is not being found.',
        )
      }
      const all = parseAntiPatterns(doc)

      // 1. `name` → the single matching entry's full body. Most
      //    token-frugal "I need THIS one" path.
      if (name && name.trim().length > 0) {
        // A title copied from the compact index may carry its clamp marker.
        const q = name.trim().replace(/…$/u, '').trimEnd().toLowerCase()
        const matches = all.filter((e) => e.name.toLowerCase().includes(q))
        if (matches.length === 0) {
          const titles = all.slice(0, 30).map((e) => `  - ${e.name}`).join('\n')
          return textResult(
            `No anti-pattern title matches "${name}". Call get_anti_patterns() for the full index. First entries:\n${titles}`,
          )
        }

        return textResult(formatAntiPatterns(matches, 'all'))
      }

      // 2. `full` → entire catalog. Explicit, expensive opt-in.
      if (full === true) {
        return textResult(formatAntiPatterns(all, 'all'))
      }

      // 3. real `category` slug → that category's full bodies. Unchanged
      //    behaviour — the existing filtered contract.
      if (category && category !== 'all') {
        const cat = category as AntiPatternCategory
        return textResult(
          formatAntiPatterns(
            all.filter((e) => e.category === cat),
            cat,
          ),
        )
      }

      // 4. default (no args, or category:'all') → compact index — density-
      //    gated to stay materially smaller than the full dump (see
      //    token-budget.test.ts for the live ratio).
      return textResult(formatAntiPatternsIndex(all, page ?? 1))
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: get_changelog — recent release notes for @pyreon/* packages
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'get_changelog',
    {
      title: 'Release notes of a Pyreon package',
      description:
        'Release notes of one @pyreon/* package, newest first, or the list of packages with a changelog. Use it to check whether a behaviour changed between versions.',
      annotations: READ_ONLY,
      inputSchema: {
        package: z
          .string()
          .optional()
          .describe('Package name (e.g. "query"). Omit to list all.'),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Maximum number of substantive versions to return. Default 5.'),
        includeDependencyUpdates: z
          .boolean()
          .optional()
          .describe('Include `Updated dependencies` bullets. Default false (usually noise).'),
        since: z
          .string()
          .optional()
          .describe('Only versions strictly newer than this (e.g. "0.12.0").'),
      },
    },
    async ({ package: pkg, limit, includeDependencyUpdates, since }) => {
      const registry = loadChangelogRegistryWithFallback()
      if (!pkg) return textResult(formatChangelogIndex(registry))

      const changelog = findChangelog(registry, pkg)
      if (changelog) {
        return textResult(
          formatChangelog(changelog, {
            limit,
            includeDependencyUpdates,
            since,
          }),
        )
      }

      const suggestions = suggestChangelogs(registry, pkg)
      const suggestText =
        suggestions.length > 0
          ? `Did you mean one of these?\n${suggestions.map((s) => `  - ${s}`).join('\n')}\n\nOr call get_changelog() with no arg for the full list.`
          : 'Call get_changelog() with no arg for the list of packages that ship a CHANGELOG.'

      return textResult(`Changelog for "${pkg}" not found.\n\n${suggestText}`)
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: audit_test_environment — mock-vnode pattern audit (T2.5.7)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'audit_test_environment',
    {
      title: 'Find tests that bypass the real render path',
      description:
        'Scans *.test.ts(x) files under ./packages for hand-built mock vnodes ({ type, props, children }) used instead of the real h()/JSX path, grouped by risk. Such tests can pass while the real render path is broken.',
      annotations: READ_ONLY,
      inputSchema: {
        minRisk: z
          .enum(['high', 'medium', 'low'])
          .optional()
          .describe('Minimum risk to surface. Default "medium".'),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Maximum entries to show per risk group. Default 20.'),
      },
    },
    async ({ minRisk, limit }) => {
      const result = auditTestEnvironment(process.cwd())
      return textResult(
        formatTestAudit(result, {
          minRisk: minRisk as AuditRisk | undefined,
          limit,
        }),
      )
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: audit_islands — project-wide islands audit (PR C of islands DX roadmap)
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'audit_islands',
    {
      title: 'Audit islands across the project',
      description:
        'Cross-file check of island() declarations against hydrateIslands registries: registered never-hydrate islands, duplicate names, registry entries with no island, nested islands and islands nothing imports. Each finding has a file, line and fix.',
      inputSchema: { json: z.boolean().optional().describe('Raw JSON instead of markdown.') },
      annotations: READ_ONLY,
    },
    async ({ json }) => {
      const result = auditIslands(process.cwd())
      return textResult(formatIslandAudit(result, { json }))
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════════
  // Tool: mcp_overview — discoverability "what tool when" map (T2.5.9)
  //
  // Reads from this package's own manifest at runtime — single source of truth.
  // Reuses the same data that drives api-reference.ts + llms-full.txt + the
  // generated docs/src/content/docs/mcp.md sections. Adding a new tool to manifest.ts
  // automatically surfaces it here on next call; no second wiring step.
  // ═══════════════════════════════════════════════════════════════════════════════

  server.registerTool(
    'mcp_overview',
    {
      title: 'Which Pyreon tool to use',
      description:
        "Every tool of this server with when to use it and an example call, in one table. Call it first when unsure which tool fits.",
      annotations: READ_ONLY,
    },
    async () => {
    const { default: manifest } = await import('./manifest')
    const tools = manifest.api.filter((e) => e.signature.startsWith('tool: '))

    const rows = tools.map((e) => {
      const whenToUse = (e.summary.split(/(?<=[.!?])\s+/)[0] ?? e.summary)
        .trim()
        .replace(/\|/g, '\\|')
      const example = (e.example.split('\n')[0] ?? '').trim().replace(/\|/g, '\\|')
      return `| \`${e.name}\` | ${whenToUse} | \`${example}\` |`
    })

    return textResult(
      `**MCP Tools (${tools.length}):**\n\n` +
        '| Tool | When to use | Example |\n' +
        '|---|---|---|\n' +
        rows.join('\n'),
    )
    },
  )

  return server
}

// ═══════════════════════════════════════════════════════════════════════════════
// Start server (stdio transport) when invoked directly as a binary.
// Imports for tests do NOT auto-start — the integration test in
// `tests/validate.test.ts` wires up an in-memory transport instead.
// ═══════════════════════════════════════════════════════════════════════════════

async function main(): Promise<void> {
  const server = createServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

// "Is this module the process entry?" — run the stdio server only when
// invoked as the `pyreon-mcp` bin, NOT when imported by a test / another
// package (which must not start a server). Cross-runtime because:
//   - Bun and Node >=24.2 expose `import.meta.main` (a boolean) — use it.
//   - Node 20/22 LTS do NOT (it's `undefined`) — a bare `if (import.meta.main)`
//     is a SILENT no-op there, so `pyreon-mcp` would start nothing on LTS.
// Fallback compares the resolved process entry URL to this module's URL.
//
// The comparison is a PURE function (`matchesProcessEntry`) so the LTS
// `undefined` path is unit-testable without an actual old Node runtime.
export function matchesProcessEntry(
  meta: boolean | undefined,
  moduleUrl: string,
  resolvedEntryUrl: string | null,
): boolean {
  if (typeof meta === 'boolean') return meta
  return resolvedEntryUrl !== null && moduleUrl === resolvedEntryUrl
}

function isProcessEntry(): boolean {
  const entry = process.argv[1]
  let resolvedEntryUrl: string | null = null
  if (entry) {
    // `realpathSync` resolves the npm `.bin` symlink so the file:// URLs match.
    try {
      resolvedEntryUrl = pathToFileURL(realpathSync(entry)).href
    } catch {
      resolvedEntryUrl = null
    }
  }

  return matchesProcessEntry(
    (import.meta as { main?: boolean }).main,
    import.meta.url,
    resolvedEntryUrl,
  )
}

if (isProcessEntry()) {
  main().catch((err) => {
    // The shared CLI theme's failure shape (rule 4), written plain: an MCP
    // client always pipes stderr into its log, so the theme's colour level
    // there is 0 and pulling the palette into this entry would buy nothing.
    const message = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error && err.stack ? err.stack.split('\n').filter((l) => /^\s+at /.test(l)) : []
    // Exit from the write's callback, not straight after it: a client reads
    // stderr through a pipe, where the write is asynchronous and an immediate
    // `process.exit` drops what is still queued (#4799).
    process.stderr.write(
      `${[
        `✗ pyreon-mcp · server error: ${message}`,
        '   fix: this is a bug in @pyreon/mcp: report it with the stack below at https://github.com/pyreon/pyreon/issues',
        ...stack.map((l) => `   ${l.trim()}`),
      ].join('\n')}\n`,
      () => process.exit(1),
    )
  })
}
