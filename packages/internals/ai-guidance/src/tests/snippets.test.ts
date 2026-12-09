import { detectPyreonPatterns, detectReactPatterns } from '@pyreon/compiler/analyze'
import ts from 'typescript'
import {
  CORE_RULES,
  renderCoreRules,
  renderToolsSection,
  renderWebAppRules,
  WEB_APP_RULES,
} from '../index'

// The guidance is what a user's assistant copies. A snippet that does not
// parse, or that Pyreon's own `validate` detectors flag, teaches the exact
// mistake the guidance exists to prevent — so every example is held to the
// same detectors the MCP `validate` tool runs, and every "wrong" snippet must
// be one those detectors actually catch.

const RULES = [...CORE_RULES, ...WEB_APP_RULES]

function syntaxErrors(code: string): string[] {
  const sf = ts.createSourceFile('snippet.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const diags = (sf as unknown as { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics
  return diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
}

function detectorCodes(code: string): string[] {
  return [
    ...detectReactPatterns(code, 'snippet.tsx'),
    ...detectPyreonPatterns(code, 'snippet.tsx'),
  ].map((d) => d.code)
}

/** Every ```tsx fence in a rendered section, with the list indentation removed. */
function fences(markdown: string): string[] {
  return [...markdown.matchAll(/^( *)```tsx\n([\s\S]*?)\n\1```$/gm)].map(([, indent, body]) =>
    (body as string)
      .split('\n')
      .map((line) => line.slice((indent as string).length))
      .join('\n'),
  )
}

describe('guidance snippets', () => {
  const examples = RULES.flatMap((r, i) => (r.example ? [[i, r.example] as const] : []))
  const wrongs = RULES.flatMap((r, i) => (r.wrong ? [[i, r.wrong] as const] : []))

  it('has examples and wrong snippets to check', () => {
    expect(examples.length).toBeGreaterThanOrEqual(5)
    expect(wrongs.length).toBeGreaterThanOrEqual(4)
  })

  it.each(examples)('rule %i: the example parses and passes every validate detector', (_i, code) => {
    expect(syntaxErrors(code)).toEqual([])
    expect(detectorCodes(code)).toEqual([])
  })

  it.each(wrongs)('rule %i: the wrong snippet parses, shows a line of itself, and trips the detector it names', (_i, wrong) => {
    expect(syntaxErrors(wrong.code)).toEqual([])
    expect(wrong.code).toContain(wrong.shown)
    if (wrong.detector === null) {
      // A KNOWN GAP, not a pass: `validate` does not catch this mistake yet
      // (the guidance covers it in prose). When a detector starts catching
      // it, this fails — set `detector` to its code.
      expect(detectorCodes(wrong.code)).toEqual([])
    } else {
      expect(detectorCodes(wrong.code)).toContain(wrong.detector)
    }
  })

  it('pins the known detector gaps by name', () => {
    expect(wrongs.filter(([, w]) => w.detector === null).map(([, w]) => w.shown)).toEqual([
      'const v = count()',
      "import { island } from '@pyreon/server'",
    ])
  })

  it('every rendered fence (mistake commented out) parses and passes the detectors', () => {
    const rendered = fences([renderCoreRules(), renderWebAppRules(), renderToolsSection()].join('\n\n'))
    expect(rendered.length).toBe(examples.length)
    for (const code of rendered) {
      expect(syntaxErrors(code)).toEqual([])
      expect(detectorCodes(code)).toEqual([])
    }
  })
})
