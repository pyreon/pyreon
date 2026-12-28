import { renderApiReferenceEntries, renderLlmsTxtLine } from '@pyreon/manifest'
import { describe, expect, it } from 'vitest'
import manifest from '../manifest'

/**
 * Locks the rendered `llms.txt` bullet so unintentional manifest edits
 * are surfaced as test failures. Run `bun run test -- -u` to update
 * intentionally.
 *
 * The `llms-full.txt` section is NOT snapshotted inline — it embeds the
 * full longExample and would balloon the test file. The CI `Docs Sync`
 * job catches drift against the generated `llms-full.txt`.
 */
describe('gen-docs — validate snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(
      `"- [@pyreon/validate](https://pyreon.dev/docs/reference/validate): Pyreon's own validation library — chainable + function-comp hybrid API, Standard Schema-native, with built-in field metadata, reactive parse, and i18n-aware error formatting. \`fieldIssuesOf(err)\` (\`@pyreon/validation/issues\`) answers \`undefined\` for a \`parseOrThrow\` failure on purpose: a schema that failed on RESPONSE data must not land on a form's fields. Convert a parse failure you want on fields with \`toFieldIssues(err.issues)\`. A server action (zero) sends an issue's \`params\` only when the schema declared them (\`min\`, \`max\`, …); \`.refine(fn, { params, publicParams: true })\` / \`.serverCheck(key, { params, publicParams: true })\` lets it send a custom check's params — mark only params that hold no submitted data."`,
    )
  })

  it('has all 27 v1 API entries', () => {
    expect(manifest.api).toHaveLength(27)
    const names = manifest.api.map((a) => a.name)
    expect(names).toEqual([
      'withField',
      'getMeta',
      'resolveMetaField',
      'parseReactive',
      'parseReactiveAsync',
      'watchValid',
      'formatError',
      'formatErrors',
      'formatErrorsByPath',
      'toFormValidator',
      'toJsonSchema',
      'serverCheck',
      'registerServerCheck',
      'catch',
      'readonly',
      'array',
      'or',
      'and',
      'pipe',
      'superRefine',
      'preprocess',
      'nonoptional',
      'stringbool',
      'never',
      'custom',
      'instanceof',
      'nativeEnum',
    ])
  })

  it('every API entry has summary + example', () => {
    for (const entry of manifest.api) {
      expect(entry.summary, `${entry.name} missing summary`).toBeTruthy()
      expect(entry.example, `${entry.name} missing example`).toBeTruthy()
    }
  })

  it('renders the MCP api-reference region (spot-checked, not full-body — MCP prose rots inline snapshots)', () => {
    const rendered = renderApiReferenceEntries(manifest)
    // one entry per api[] item, keyed validate/<name>
    expect(Object.keys(rendered)).toHaveLength(manifest.api.length)
    for (const key of Object.keys(rendered)) expect(key).toMatch(/^validate\//)
    expect(rendered['validate/toJsonSchema']).toBeDefined()
    expect(rendered['validate/withField']).toBeDefined()
    expect(rendered['validate/serverCheck']).toBeDefined()
    // notes carry the summary; the mistakes catalog renders on `mistakes`
    expect(rendered['validate/toJsonSchema']!.notes).toContain('draft 2020-12')
    expect(rendered['validate/toJsonSchema']!.mistakes).toContain('unrepresentable')
  })
})
