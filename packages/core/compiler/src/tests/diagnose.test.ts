import { build } from 'esbuild'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { diagnoseError, ERROR_PATTERNS } from '../diagnose'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('diagnoseError (browser-safe error catalog)', () => {
  it('explains a memory router initialIndex outside its entries', () => {
    const result = diagnoseError(
      '[Pyreon Router] initialIndex 5 is outside initialEntries (0–2) — starting at entry 2. Pass an index into the initialEntries array.',
    )
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('initialIndex')
    expect(result!.fix).toContain('initialEntries.length - 1')
    // The option name alone is not this entry.
    expect(diagnoseError('what does initialIndex do?')?.cause ?? '').not.toContain('clamps')
  })

  it('explains a memory router that cancelled an external redirect', () => {
    const result = diagnoseError(
      `[Pyreon Router] mode: 'memory' does not follow the external redirect to "https://example.com/pay" — it would navigate the whole page. Navigation cancelled; call window.location.assign() yourself if leaving the page is intended.`,
    )
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('memory')
    expect(result!.fix).toContain('window.location.assign')
    // An ordinary redirect message is not this entry.
    expect(diagnoseError('redirect loop detected')?.fix ?? '').not.toContain('window.location.assign')
  })

  it('explains an effect cleanup that threw when a server request ended', () => {
    const result = diagnoseError('[Pyreon SSR] An effect cleanup threw while a request ended: TypeError: x is not a function')
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('cleanup')
    expect(result!.fix).toContain('onMount')
    // Another SSR message is not this entry.
    expect(diagnoseError('[Pyreon] SSR render failed for /x: TypeError: boom')?.fix ?? '').not.toContain('Find the cleanup')
  })

  it('explains a request-end callback that threw', () => {
    const result = diagnoseError('[Pyreon SSR] A request-end callback threw: TypeError: x is not a function')
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('registerErrorHandler')
    expect(result!.fix).toContain('startup')
    // The effect-cleanup message is a different entry.
    expect(diagnoseError('[Pyreon SSR] An effect cleanup threw while a request ended:')?.cause ?? '').not.toContain('registerErrorHandler')
    expect(diagnoseError('totally unrelated message')).toBeNull()
  })

  it('explains a per-request registry whose dispose threw', () => {
    const result = diagnoseError('[Pyreon SSR] Disposing the request registry (__PYREON_STORE_DISPOSE_REGISTRY__) threw: Error: socket closed')
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('per-request registry')
    expect(result!.fix).toContain('must not throw')
    // The effect-cleanup message is a different entry.
    expect(diagnoseError('[Pyreon SSR] An effect cleanup threw while a request ended:')?.cause ?? '').not.toContain('per-request registry')
  })

  it('explains a loader notFound() that answered 500 (SSR and the data endpoint)', () => {
    for (const message of [
      '[Pyreon] SSR render failed for /items/9999: Error: Not Found',
      'Error: [Pyreon Router] data endpoint returned HTTP 500',
      'notFound() in my loader returns 500 Internal Server Error',
    ]) {
      const result = diagnoseError(message)
      expect(result, message).not.toBeNull()
      expect(result!.cause).toContain('notFound()')
      expect(result!.fix).toContain('HTTP 404')
    }
    // A generic SSR failure is not this entry.
    expect(diagnoseError('[Pyreon] SSR render failed for /x: TypeError: data is not a function')?.cause ?? '').not.toContain('notFound()')
  })

  it('explains first-loader data that stays empty without diagnosing an in-flight loader', () => {
    for (const message of [
      'useLoaderData() is undefined after the first loader resolved',
      'The first loader completed but useLoaderData() is empty',
    ]) {
      const result = diagnoseError(message)
      expect(result?.cause).toContain('pendingComponent')
      expect(result?.fix).toContain('first-loader-arrival')
    }
    expect(diagnoseError('useLoaderData() is undefined while the first loader is pending')).toBeNull()
  })

  it('teaches the useLoaderData() accessor contract (#4814)', () => {
    for (const message of [
      'useLoaderData() returns a function instead of my data',
      "TypeError: useLoaderData<Post[]>(...).map is not a function",
      "useLoaderData result: Property 'title' does not exist on type '() => Post'.",
      'useLoaderData value never updates after router.revalidate()',
      'loader data does not update on revalidate while the page stays mounted',
    ]) {
      const result = diagnoseError(message)
      expect(result, message).not.toBeNull()
      expect(result!.cause, message).toContain('reactive accessor')
      expect(result!.fix, message).toContain('{data().title}')
    }
    // An unrelated loader complaint is not this entry.
    expect(diagnoseError('useLoaderData() is undefined while the first loader is pending')).toBeNull()
    expect(diagnoseError('TypeError: items.map is not a function')?.cause ?? '').not.toContain('reactive accessor')
  })
  it('teaches the cross-scope prop-alias leak (#3815) ahead of the generic `X is not defined` entry', () => {
    const result = diagnoseError('ReferenceError: props is not defined')
    expect(result?.cause).toContain('#3815')
    expect(result?.fix).toContain('@pyreon/compiler')
  })
  it('answers a browser global read on the server with onMount / isServer, ahead of the generic `X is not defined` entry', () => {
    for (const name of ['window', 'document', 'localStorage', 'navigator']) {
      // V8's exact text for the SSR read (`ReferenceError: window is not defined`).
      const result = diagnoseError(`ReferenceError: ${name} is not defined`)
      expect(result?.cause, name).toContain(`\`${name}\` exists only in the browser`)
      expect(result?.fix, name).toContain('onMount')
      expect(result?.fix, name).toContain('isServer')
    }
    // Not a browser global: still the compiler scope-leak entry.
    expect(diagnoseError('ReferenceError: rowLabel is not defined')?.fix).toContain('@pyreon/compiler')
    // A substring of a longer identifier is not the global.
    expect(diagnoseError('ReferenceError: mywindow is not defined')?.cause ?? '').not.toContain('exists only in the browser')
  })
  it('diagnoses a known error pattern (cause + fix)', () => {
    const result = diagnoseError('count is not a function')
    expect(result).not.toBeNull()
    expect(result!.cause).toContain('count')
    expect(result!.fix).toContain('signal')
  })

  it('returns null for an unrelated error', () => {
    expect(diagnoseError('ENOTFOUND some.host — network unreachable')).toBeNull()
  })

  it('diagnoses a @pyreon/flow JSX component reaching native unlowered (createFlow DOES lower)', () => {
    for (const sym of ['Flow', 'Background', 'Controls', 'MiniMap', 'NodeResizer']) {
      for (const symptom of [
        `cannot find '${sym}' in scope`,
        `Unresolved reference '${sym}'`,
      ]) {
        const r = diagnoseError(symptom)
        expect(r, symptom).not.toBeNull()
        // The whole point of this entry: distinguish it from an unsupported
        // PROP SHAPE (charts' PieChart/GaugeChart decline path) — createFlow
        // itself lowers, only the JSX render layer does not.
        expect(r!.cause).toContain('createFlow')
        expect(r!.fix).toContain('PyreonFlowState')
        expect(r!.fix).toMatch(/PyreonFlowEdgeCanvas|webview/)
      }
    }
  })

  it('diagnoses a streamed Suspense boundary whose child threw (incl. a failed lazy() import)', () => {
    // The exact line runtime-server logs (dev) when a boundary child throws.
    const r = diagnoseError(
      '[Pyreon SSR] Suspense boundary caught an error — fallback will remain: Error: chunk 404',
    )
    expect(r).not.toBeNull()
    expect(r!.cause).toContain('lazy()')
    expect(r!.fix).toContain('renderToString')
  })

  it('diagnoses the compat hook-context error, pointing at a core lazy() in a compat app', () => {
    // The exact message the compat hook runtime throws.
    const r = diagnoseError('Error: [Pyreon] Hook called outside of a component render')
    expect(r).not.toBeNull()
    expect(r!.cause).toContain('@pyreon/core')
    expect(r!.fix).toContain('defineAsyncComponent')
  })

  it('diagnoses the content audit orphaned-md-file finding, naming the pre-0.54 collection misread', () => {
    // The finding's message as `auditContent` builds it.
    const r = diagnoseError(
      "Markdown file `src/content/blog/hello.md` lives under `src/content/` but is not under any declared collection's `path`. The runtime ignores it.",
    )
    expect(r?.cause).toContain('blogCollection()')
    expect(r?.fix).toContain('npx @pyreon/cli upgrade')
    expect(diagnoseError('content audit: orphaned-md-file in src/content/x.md')?.cause).toContain('no declared collection')
  })

  it('diagnoses a compat jsx-runtime shipped without jsxDEV, and runtime-dom/transition without TransitionGroup (#4283)', () => {
    // The exact browser message from the issue (Vite dev on the published 0.53.0 packages).
    const dev = diagnoseError(
      "The requested module '/node_modules/@pyreon/react-compat/lib/jsx-runtime.js?v=713f229b' does not provide an export named 'jsxDEV'",
    )
    expect(dev?.cause).toContain('jsxDEV')
    expect(dev?.cause).toContain('compat')
    expect(dev?.fix).toContain('0.53.0')
    // The bundler's word order for the same missing export.
    const build = diagnoseError('"jsxDEV" is not exported by "node_modules/@pyreon/react-compat/lib/jsx-runtime.js"')
    expect(build?.cause).toContain('jsxDEV')

    const tg = diagnoseError(
      '"TransitionGroup" is not exported by "node_modules/@pyreon/runtime-dom/lib/transition-entry.js", imported by "src/App.tsx".',
    )
    expect(tg?.cause).toContain('TransitionGroup')
    expect(tg?.fixCode).toContain("from '@pyreon/runtime-dom'")
  })

  it('diagnoses the React migrator refusing two overlapping rewrites (#4287)', () => {
    // The exact message `migrateReactCode` throws (react-intercept.ts, applyRange).
    const r = diagnoseError(
      'Error: [Pyreon] migrateReactCode: two rewrites overlap at offset 412. Please report this input at https://github.com/pyreon/pyreon/issues.',
    )
    expect(r?.cause).toContain('offset 412')
    expect(r?.cause).toContain('nothing was changed')
    expect(r?.fix).toContain('by hand')
  })

  it('diagnoses a failed code-split chunk (the residual of deferred lazy hydration)', () => {
    // The messages Chromium, Firefox and Safari throw for a failed dynamic import.
    for (const msg of [
      'TypeError: Failed to fetch dynamically imported module: https://x/assets/Page-abc.js',
      'TypeError: error loading dynamically imported module: https://x/assets/Page-abc.js',
      'TypeError: Importing a module script failed.',
    ]) {
      const r = diagnoseError(msg)
      expect(r, msg).not.toBeNull()
      expect(r!.cause).toContain('lazy()')
      expect(r!.fix).toContain('ErrorBoundary')
    }
  })

  it('diagnoses a VNode array rendered as "[object Object]"', () => {
    for (const symptom of [
      '[object Object],[object Object]',
      'my list renders [object Object]',
      'array of vnodes renders [object Object]',
    ]) {
      const r = diagnoseError(symptom)
      expect(r, symptom).not.toBeNull()
      expect(r!.cause.toLowerCase()).toContain('array')
      expect(r!.fix).toMatch(/mountChild|_mountSlot|<For|\.map/)
    }
  })

  describe('"X is not a function" teaches BOTH causes (signal-not-called + reactive-prop auto-unwrap)', () => {
    // The pre-amendment entry diagnosed ONLY "if this is a signal, call it" —
    // actively wrong for the PZ-10 shape, where the compiler auto-unwrapped a
    // reactive prop to its VALUE and the fix is the OPPOSITE (stop calling it).
    it('names the signal cause AND the reactive-prop cause', () => {
      const result = diagnoseError('props.list is not a function')
      expect(result).not.toBeNull()
      expect(result!.cause).toContain('signal')
      expect(result!.cause).toContain('auto-unwraps')
      expect(result!.cause).toContain('VALUE')
      expect(result!.fix).toContain('list()')
      expect(result!.fix).toContain('list={() => value}')
      expect(result!.fixCode).toContain('<Child list={() => items()} />')
    })

    it('the _mountSlot cleanup shape still routes to its specific entry (ordering preserved)', () => {
      const result = diagnoseError('Unhandled effect error: g is not a function at Object.cleanup')
      expect(result).not.toBeNull()
      expect(result!.cause).toContain('_mountSlot')
    })
  })

  describe('"[object Object]" in a text position teaches the extract-a-component fix (PZ-02)', () => {
    it("matches runtime-dom's dev warning text verbatim", () => {
      const result = diagnoseError(
        '[Pyreon] A VNode was coerced to "[object Object]" in a text binding. A JSX-returning helper called inline under a DOM element ({cell(x)}) compiles as reactive TEXT, not a mount.',
      )
      expect(result).not.toBeNull()
      expect(result!.fix).toContain('Extract a real component')
      expect(result!.fixCode).toContain('<Cell s={row.status} />')
    })

    it('matches a plain user report mentioning text/render context', () => {
      const result = diagnoseError(
        'my table renders [object Object] instead of the badge component',
      )
      expect(result).not.toBeNull()
      expect(result!.cause).toContain('"[object Object]"')
      expect(result!.fix).toContain('Extract a real component')
    })

    it('does NOT hijack innerHTML-mentioning reports (dangerouslySetInnerHTML entry wins)', () => {
      const result = diagnoseError(
        'dangerouslySetInnerHTML rendered [object Object] and the element is empty',
      )
      expect(result).not.toBeNull()
      expect(result!.cause).toContain('dangerouslySetInnerHTML')
    })

    it('does NOT hijack the hydration-parity duplicate-list shape', () => {
      const result = diagnoseError('my <For> list is duplicated twice after hydration')
      expect(result).not.toBeNull()
      expect(result!.fix).toContain('Upgrade')
      expect(result!.cause).toContain('hydration')
    })

    it('does NOT match a bare "[object Object]" with no text/render context (avoids over-broad regex)', () => {
      // e.g. an [object Object] in a URL / header / JSON payload report —
      // not this entry's business.
      const result = diagnoseError('request failed: invalid header value [object Object]')
      expect(result).toBeNull()
    })
  })

  it.each([
    ['[Pyreon] <Link> rendered without a `to` (it has href="/a"): it links nowhere. Write <Link to="/path">.', 'link-unify'],
    ['[Pyreon] <Link to="javascript:alert(1)"> is a script URL, so it renders without an href and never navigates.', 'http(s)'],
    ['[Pyreon] internal <a href="/a"> triggers a full page reload — use <Link to="/a"> for client-side navigation.', 'data-allow-reload'],
  ])('explains the link warning %s', (message, fix) => {
    expect(diagnoseError(message)?.fix).toContain(fix)
  })

  it('diagnoses the Link-without-provider shape (dev warning + old-behavior symptoms)', () => {
    // The exact dev warning @pyreon/router emits:
    const warned = diagnoseError(
      '[Pyreon] <Link to="/settings"> rendered without a RouterProvider — falling back to a plain anchor (full page load on click). Wrap the tree in <RouterProvider router={…}>.',
    )
    expect(warned).not.toBeNull()
    expect(warned!.fix).toContain('RouterProvider')
    // A user-described symptom of the PRE-fix behavior (hash-fallback href):
    const symptom = diagnoseError('RouterLink renders #/settings href in history mode')
    expect(symptom).not.toBeNull()
    expect(symptom!.cause).toContain('RouterProvider')
  })
})

describe('@pyreon/compiler/diagnose is browser-safe (no TypeScript compiler API)', () => {
  // The whole point of extracting `diagnose.ts` out of `react-intercept.ts`
  // (which `import ts from 'typescript'`) is that the error catalog can load
  // in the BROWSER — the dev-time throw-time fix printer runs client-side and
  // must not drag the ~8 MB TypeScript compiler into the client bundle.
  //
  // Bisect-verify: add `import ts from 'typescript'` + a `ts.SyntaxKind` use
  // to `diagnose.ts` → this test fails (the markers appear in the bundle).
  it('bundling diagnose.ts for the browser pulls ZERO TypeScript compiler API', async () => {
    const r = await build({
      entryPoints: [join(SRC, 'diagnose.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      logLevel: 'silent',
    })
    const out = r.outputFiles[0]!.text
    expect(out).not.toContain('createSourceFile')
    expect(out).not.toContain('SyntaxKind')
    expect(out).not.toContain('createLanguageService')
    // The catalog is pure regex + strings — a self-contained module, so the
    // browser bundle stays small (hundreds of KBs). `typescript` would balloon
    // it to MBs (~9 MB). This bound is a TS-detection proxy, not a size
    // budget: the catalog itself reached ~200 KB of plain strings by #4086,
    // so the bound sits well above the catalog and far below a bundled TS.
    expect(out.length).toBeLessThan(400_000)
  })
})

describe('diagnoseError — <select value> symptom entry (PZ-09)', () => {
  it('matches the words a user would paste for the select-value symptom', () => {
    for (const text of [
      'my select always shows the first option',
      'select value not working after upgrade',
      "the select value isn't selected on load",
      'select is stuck on first option',
      'wrong option selected in my select on SSR page',
    ]) {
      const r = diagnoseError(text)
      expect(r, text).not.toBeNull()
      expect(r!.cause).toContain('select')
      expect(r!.fix).toContain('Upgrade')
    }
  })

  it('does not fire on unrelated select/option text', () => {
    expect(diagnoseError('how do I select text in an input')).toBeNull()
    expect(diagnoseError('querySelector returns the first option element')).toBeNull()
  })
})

describe('diagnoseError — text-binding coercion residuals (post VNode-upgrade)', () => {
  it('matches the plain-primitive array comma-join symptom', () => {
    for (const text of [
      'my signal array renders a,b instead of separate nodes',
      'text binding shows comma-separated values',
    ]) {
      const r = diagnoseError(text)
      expect(r, text).not.toBeNull()
      expect(r!.cause).toContain('text-FIRST')
      expect(r!.fix).toContain('For each')
    }
  })

  it('matches the parentless-text-node warning', () => {
    const r = diagnoseError('[Pyreon] A VNode was coerced: the bound text node has no parent')
    expect(r).not.toBeNull()
    expect(r!.fix).toContain('mountChild')
  })

  it('does not fire on unrelated comma text', () => {
    expect(diagnoseError('how do I join an array with commas in JS')).toBeNull()
  })
})

describe('diagnoseError — TypeScript 7 Compiler-API removal entry', () => {
  it('maps the cryptic ESNext deref (bunx MCP crash) to the override that causes it', () => {
    // The exact runtime error a fresh `bunx @pyreon/mcp` throws under TS7.
    const r = diagnoseError("Cannot read properties of undefined (reading 'ESNext')")
    expect(r).not.toBeNull()
    expect(r!.cause).toContain('TypeScript 7')
    expect(r!.fix).toContain('Remove the override')
    // The project's own version is not the cause, so no advice to pin it.
    expect(JSON.stringify(r)).not.toContain('<7')
  })

  it('does not fire on an unrelated "reading X" TypeError', () => {
    expect(
      diagnoseError("Cannot read properties of undefined (reading 'foo')"),
    ).toBeNull()
  })

  it('diagnoses the SVG className-assignment throw (the flow-edge bug)', () => {
    for (const msg of [
      'Cannot set property className of #<SVGElement> which has only a getter',
      'setting getter-only property "className"',
      'my flow edges lines do not render',
    ]) {
      const r = diagnoseError(msg)
      expect(r, msg).not.toBeNull()
      expect(r!.cause).toContain('SVGAnimatedString')
      expect(r!.fix).toContain('_setClass')
    }
  })

  it('does not fire on an unrelated className mention', () => {
    expect(diagnoseError('the className prop was updated')).toBeNull()
  })
})

describe('diagnoseError — validate compiler unsupported-node entry', () => {
  it('names the option-dependent format bail and the emittable check', () => {
    for (const msg of [
      '[Pyreon] emitValidator: cannot emit an unsupported node (string.url with a protocol option)',
      '[Pyreon] emitSchemaSource: unsupported node (string.email with a precision option)',
    ]) {
      const r = diagnoseError(msg)
      expect(r, msg).not.toBeNull()
      expect(r!.cause).toContain('with a')
      expect(r!.fix).toContain('emittable')
    }
  })

  it('does not fire on an unrelated unsupported message', () => {
    expect(diagnoseError('unsupported node type in the AST')).toBeNull()
  })
})

describe('diagnoseError — 0.51 `<Chart options>` against the 0.52 engine', () => {
  it("maps the type checker's unknown-prop error to the marks rewrite", () => {
    const d = diagnoseError(
      "Type '{ options: () => EChartsOption; }' is not assignable to type 'IntrinsicAttributes & ChartProps<unknown>'.\n  Property 'options' does not exist on type 'IntrinsicAttributes & ChartProps<unknown>'.",
    )
    expect(d?.cause).toContain('`options`')
    expect(d?.cause).toContain('0.52 removed')
    expect(d?.fixCode).toContain('<Bar y="revenue" />')
  })

  it('does not fire on an unknown `options` prop of an unrelated component', () => {
    const d = diagnoseError("Property 'options' does not exist on type 'IntrinsicAttributes & SelectProps'.")
    expect(d?.cause ?? '').not.toContain('ECharts wrapper')
  })
})

describe('signal method called on its value', () => {
  it('explains the accidental extra signal call', () => {
    const result = diagnoseError('TypeError: count(...).set is not a function')
    expect(result?.cause).toContain('signal method')
    expect(result?.fix).toContain('count.set(...)')
    expect(result?.fix).toContain('native binary')
  })
})

describe('compiled named-function bindings', () => {
  it('explains an extra call inserted into a function declaration', () => {
    const result = diagnoseError('Expected { but found ( in function count()() { return count }')
    expect(result?.cause).toContain('outer signal')
    expect(result?.fix).toContain('native binary')
  })
})

describe('Plain Mode signal-bridge warnings are diagnosable', () => {
  it.each([
    '[plain] signalOf() takes exactly one state/derived binding declared in plain code (`signalOf(count)`); this call is left as-is and will throw at runtime.',
    '[plain] state.from() takes exactly one signal argument.',
    '[plain] derived.from() takes exactly one signal argument.',
  ])('%s', (msg) => {
    const d = diagnoseError(msg)
    expect(d?.cause).toContain('signal bridge')
  })
})

it('explains a Plain Mode tag that has no value', () => {
  const d = diagnoseError("[Pyreon] A JSX tag that is a prop or state has no value. Nothing will be rendered. Give it a component or an element name, or a default: `{ as: Tag = 'div' }`.")
  expect(d?.fix).toContain("{ as: Tag = 'div' }")
})

describe('diagnoseError — the native audit moved out of the web compiler', () => {
  const shapes = (name: string, from: string): string[] => [
    `Module '"${from}"' has no exported member '${name}'.`,
    `SyntaxError: The requested module '${from}' does not provide an export named '${name}'`,
    `"${name}" is not exported by "../../core/compiler/lib/audits.js", imported by "src/x.ts".`,
    `No matching export in "../../core/compiler/lib/audits.js" for import "${name}"`,
  ]

  it.each(['auditNative', 'detectNativePatterns'])(
    '%s points at the native compiler /audit subpath in every error shape, from the main entry or /audits',
    (name) => {
      for (const from of ['@pyreon/compiler', '@pyreon/compiler/audits']) {
        for (const message of shapes(name, from)) {
          const d = diagnoseError(message)
          expect(d, message).not.toBeNull()
          expect(d?.cause).toContain('native compiler package')
          expect(d?.fix).toContain('/audit')
        }
      }
    },
  )
})

describe('diagnoseError — exports moved off the @pyreon/compiler main entry', () => {
  const shapes = (name: string): string[] => [
    `Module '"@pyreon/compiler"' has no exported member '${name}'.`,
    `SyntaxError: The requested module '@pyreon/compiler' does not provide an export named '${name}'`,
    `"${name}" is not exported by "../../core/compiler/lib/index.js", imported by "src/x.ts".`,
    `No matching export in "../../core/compiler/lib/index.js" for import "${name}"`,
  ]

  it.each([
    ['detectReactPatterns', 'analyze'],
    ['analyzeReactivity', 'analyze'],
    ['auditIslands', 'audits'],
    ['generateContext', 'audits'],
    ['analyzeValidate', 'validate'],
    ['emitValidator', 'validate'],
  ])('%s points at @pyreon/compiler/%s in every error shape a bundler or tsc prints', (name, subpath) => {
    for (const message of shapes(name)) {
      const d = diagnoseError(message)
      expect(d, message).not.toBeNull()
      expect(d?.cause).toContain(`@pyreon/compiler/${subpath}`)
      expect(d?.fixCode).toContain(`from '@pyreon/compiler/${subpath}'`)
    }
  })

  it('does not fire for an export that still lives on the main entry', () => {
    expect(diagnoseError(`Module '"@pyreon/compiler"' has no exported member 'transformJSX'.`)?.cause ?? '').not.toContain('moved')
  })
})

describe('controlled checkbox reset diagnosis', () => {
  it('explains stale checked state after a signal reset', () => {
    for (const symptom of [
      'checkbox remains checked after signal reset',
      'radio signal reset stays checked',
    ]) {
      expect(diagnoseError(symptom)?.cause).toContain('defaultChecked')
    }
    expect(diagnoseError('checkbox reset works correctly')).toBeNull()
  })
})

describe('live boolean state diagnostics', () => {
  it.each(['indeterminate attribute changes but checkbox is not mixed', 'video stays audible after muted becomes true'])('diagnoses %s', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('live state')
    expect(result?.fix).toContain('@pyreon/runtime-dom')
    expect(result?.fixCode).toContain('indeterminate')
  })

  it('does not claim DOM defaultValue is unsupported', () => {
    const result = diagnoseError('<textarea default-value="hello"></textarea>')
    expect(result?.cause).toContain('DOM supports `defaultValue`')
    expect(result?.fix).toContain('SSR initial content')
  })

  it('does not match unrelated checkbox or media reports', () => {
    expect(diagnoseError('video network connection interrupted')).toBeNull()
    expect(diagnoseError('checkbox border color is blue')).toBeNull()
  })
})


describe('generic boolean attribute diagnosis retains normalization guidance', () => {
  it.each(['aria-disabled="undefined"', 'hidden="false"', 'screen reader announces wrong checked state'])('%s', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('setAttribute')
    expect(result?.cause).toContain('hydration')
    expect(result?.fix).toContain('_setAttr')
    expect(result?.fix).toContain('ARIA booleans stringify')
    expect(result?.fixCode).toContain('aria-disabled')
  })
})

describe('diagnoseError — null-prototype props', () => {
  it.each(['hasOwnProperty', 'toString'])('props.%s is not a function → Object.hasOwn guidance', (m) => {
    const result = diagnoseError(`TypeError: props.${m} is not a function`)
    expect(result?.cause).toContain('null-prototype')
    expect(result?.fix).toContain('Object.hasOwn')
  })

  it('leaves a bare `x is not a function` to the signal/prop entry', () => {
    expect(diagnoseError('TypeError: count is not a function')?.cause).not.toContain('null-prototype')
  })
})

describe('diagnoseError — JSON script body given the script-code escape', () => {
  // The real message: parse JSON-LD whose `<!--` got the pre-fix `<\!--` rewrite.
  const engineMessage = (() => {
    const body = JSON.stringify({ description: 'a <!-- b' }).replace(/<!--/g, '<\\!--')
    try {
      JSON.parse(body)
    } catch (err) {
      return (err as Error).message
    }
    throw new Error('expected JSON.parse to reject `\\!`')
  })()

  it.each([
    engineMessage,
    'SyntaxError: Bad escaped character in JSON at position 8 (line 1 column 9)',
    'SyntaxError: JSON.parse: bad escaped character at line 1 column 25 of the JSON data',
    'SyntaxError: JSON Parse error: Invalid escape character !',
  ])('%s → escapeJsonForScript guidance', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('<\\!--')
    expect(result?.fix).toContain('escapeJsonForScript')
    expect(result?.fixCode).toContain("from '@pyreon/core'")
  })

  it('leaves other JSON syntax errors alone', () => {
    expect(diagnoseError('SyntaxError: Unexpected end of JSON input')?.fix ?? '').not.toContain(
      'escapeJsonForScript',
    )
  })
})

describe('diagnoseError — keyed <For> row keeps the first value of a replaced item (#4468)', () => {
  it.each([
    'my <For> row does not update after toggling a todo',
    'the todo row label never updates on web, only the count moves (works on iOS)',
    'keyed list row keeps the old value after setTodos',
    'list item keeps the first done value on web after an update',
  ])('diagnoses %s', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('ONCE per key')
    expect(result?.fix).toContain('isDone(t.id)')
    expect(result?.fix).toContain('for-stale-item-field')
    expect(result?.fixCode).toContain('isDone')
  })

  it('does not fire on unrelated list or loop reports', () => {
    expect(diagnoseError('for loop counter does not reset')?.cause ?? '').not.toContain('ONCE per key')
    expect(diagnoseError('virtual list scroll position jumps')?.cause ?? '').not.toContain('ONCE per key')
  })
})

describe('diagnoseError — run-once early return and props copies (#4254)', () => {
  it.each([
    'props-early-return-conditional',
    'static-early-return-conditional',
    'my component is stuck on the skeleton after loading finishes',
    'early return on props.loading never updates',
  ])('explains the pinned early return for %s', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('run ONCE')
    expect(result?.fix).toContain('props-early-return-conditional')
    expect(result?.fixCode).toContain('return () =>')
  })

  it.each([
    'props-object-copy',
    'const merged = Object.assign({}, props, { extra: 1 }) — title never updates',
    'spreading props into an object lost reactivity',
  ])('explains the props copy for %s', (message) => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('copied into a plain object')
    expect(result?.fix).toContain('mergeProps(props')
  })

  it('leaves the body destructure to its own entry', () => {
    expect(diagnoseError('props destructured in the body, value frozen')?.cause).toContain(
      'destructured `props`',
    )
  })
})

describe('diagnoseError — <For> without by', () => {
  it.each([
    '[Pyreon] <For> requires a `by` prop: a function returning a stable, unique key for each item (got no `by`).',
    '[Pyreon] <For> requires a `by` prop',
    '<For> without a "by" prop throws when it mounts: "by" is required to key the rows.',
  ])('%s → names the by prop', (message) => {
    const result = diagnoseError(message)
    expect(result?.fix).toContain('by={(item) => item.id}')
    expect(result?.cause).toContain('`key`')
  })
})

describe('diagnoseError — signal method called without its signal', () => {
  const message =
    '[Pyreon] signal.update() was called without its signal. Signal methods read `this`, so a detached reference such as promise.then(sig.update) or ref={props.sig.update} cannot work. Pass an arrow instead: (v) => sig.update(v).'

  it('explains the detached-method throw and names the arrow fix', () => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('`update` ran detached from its signal')
    expect(result?.fix).toContain('(v) => sig.update(v)')
    expect(result?.fixCode).toBe('(v) => sig.update(v)')
  })
})

describe('diagnoseError — visible island with nothing to observe (#4435)', () => {
  const message =
    "[Pyreon] island \"Tagline\" uses hydrate: 'visible' but nothing in it can be observed: the island is `display: contents` and holds no element (only text, or nothing). It will hydrate when its nearest boxed ancestor scrolls into view. Wrap the content in an element, or use hydrate: 'idle' or 'load'. (Reported once per page.)"

  it('names the island, the fallback and the fix', () => {
    const result = diagnoseError(message)
    expect(result?.cause).toContain('island "Tagline"')
    expect(result?.cause).toContain('nearest ancestor that has a box')
    expect(result?.fix).toContain('real element root')
  })

  it('does not fire on unrelated visible-strategy text', () => {
    expect(diagnoseError("island uses hydrate: 'visible' and loads late")?.cause ?? '').not.toContain('box-less')
  })
})

describe('diagnoseError — a throw while hydrating a subtree', () => {
  test('the runtime-dom message names the component and the containment', () => {
    const result = diagnoseError('[Pyreon] <ProfileCard> threw during hydration: TypeError: x is undefined')
    expect(result?.cause).toContain('<ProfileCard>')
    expect(result?.cause).toContain('hydrated')
    expect(result?.fix).toContain('ErrorBoundary')
  })

  test('an unrelated message does not match', () => {
    expect(diagnoseError('[Pyreon] <ProfileCard> threw during render: boom')?.cause ?? '').not.toContain(
      'hydrated',
    )
  })
})

describe('diagnoseError — a component that failed on mount', () => {
  test.each([
    ['setup', 'in its body'],
    ['render', 'while its content was built'],
  ])('threw during %s: names the component and what to do', (phase, where) => {
    const result = diagnoseError(`[Pyreon] <Clock> threw during ${phase}: Error: no answer`)
    expect(result?.cause).toContain('`<Clock>` threw')
    expect(result?.cause).toContain(where)
    expect(result?.fix).toContain('ErrorBoundary')
  })
})

// Router tabs (`routerTabs()`, 0.54). The messages below are the router's REAL
// runtime text, captured from `createRouter` / `selectTab` (the tab name is
// JSON-quoted at runtime), plus the source-shaped form the catalog gate samples.
describe('diagnoseError — router tabs', () => {
  it('explains a plain tabs array and names routerTabs()', () => {
    const d = diagnoseError(
      '[Pyreon Router] createRouter({ tabs }) takes routerTabs([...]) from @pyreon/router, not an array (`pyreon upgrade` rewrites it).',
    )
    expect(d?.cause).toContain('plain array')
    expect(d?.fixCode).toContain('tabs: routerTabs([')
  })

  it('explains selectTab of an unknown tab, quoted (runtime) or not (source)', () => {
    for (const msg of [
      '[Pyreon Router] selectTab("nope"): no tab with that name (configured: feed, me).',
      '[Pyreon Router] selectTab(nope): no tab with that name (configured: feed, me).',
    ]) {
      const d = diagnoseError(msg)
      expect(d?.cause).toContain('selectTab("nope")')
      expect(d?.cause).toContain('configured: feed, me')
      expect(d?.fixCode).toContain('routerTabs([')
    }
  })

  it('explains selectTab on a router without tabs', () => {
    const d = diagnoseError(
      '[Pyreon Router] selectTab("feed"): this router has no `tabs` — pass `createRouter({ tabs: routerTabs([...]) })`.',
    )
    expect(d?.cause).toContain('WITHOUT `tabs`')
    expect(d?.fixCode).toContain('routerTabs([')
  })

  it('does not fire on unrelated router text', () => {
    expect(diagnoseError('[Pyreon Router] navigation to /x was cancelled by a guard')).toBeNull()
  })
})

describe('diagnoseError — compiled sink version skew (_setProp / _setText)', () => {
  it('names the version skew for a missing `_setText` export, in every phrasing', () => {
    for (const msg of [
      "SyntaxError: The requested module '/node_modules/@pyreon/runtime-dom/lib/index.js' does not provide an export named '_setText'",
      'ReferenceError: _setText is not defined',
      'TypeError: _setText is not a function',
    ]) {
      const d = diagnoseError(msg)
      expect(d, msg).not.toBeNull()
      expect(d!.cause).toContain('_setText')
      expect(d!.fix).toContain('pyreon upgrade')
    }
  })

  it('still names `_setProp`, and leaves an unrelated `_setTextContent` alone', () => {
    expect(diagnoseError('ReferenceError: _setProp is not defined')?.cause).toContain('_setProp')
    // Answered by the generic undeclared-name entry, not as a version skew.
    expect(diagnoseError('ReferenceError: _setTextContent is not defined')?.cause ?? '').not.toContain('version skew')
  })

  it('names the static attribute twins (#5182)', () => {
    for (const name of ['_setAttrStatic', '_setClassStatic', '_setHtmlStatic']) {
      const msg = `SyntaxError: The requested module '/node_modules/@pyreon/runtime-dom/lib/index.js' does not provide an export named '${name}'`
      expect(diagnoseError(msg)?.cause, name).toContain(name)
      expect(diagnoseError(`ReferenceError: ${name} is not defined`)?.cause, name).toContain('version skew')
    }
  })
})

// #5103 / #5130: the router's runtime text for a thrown client guard, a
// refused revalidate and a failed Link navigation, plus the
// source-shaped forms the catalog gate samples.
describe('diagnoseError — router guard throws and refused data (#5103, #5130)', () => {
  it('explains a client guard that threw', () => {
    for (const msg of [
      '[Pyreon Router] A navigation guard or route middleware threw on the navigation to "/admin", so the navigation was cancelled.',
      '[Pyreon Router] A navigation guard or route middleware threw on the navigation to "%s", so the navigation was cancelled.',
    ]) {
      const d = diagnoseError(msg)
      expect(d?.cause).toContain('threw on the client navigation')
      expect(d?.fixCode).toContain('beforeEach')
    }
  })

  it('explains a refused revalidate, with or without the status', () => {
    const a = diagnoseError(
      '[Pyreon Router] revalidate() of "/dash": the server answered HTTP 403 without the route\'s data (its guards or middleware refused it, or a page answered instead), so the data on screen is no longer shown.',
    )
    expect(a?.cause).toContain('/dash')
    expect(a?.cause).toContain('HTTP 403')
    const b = diagnoseError('[Pyreon Router] The server refused the data of "/dash" on revalidate(), and the page was not reloaded.')
    expect(b?.cause).toContain('/dash')
    expect(b?.cause).toContain('with a refusal')
  })

  it('explains a template around a meta.title that has it already', () => {
    const d = diagnoseError(
      '[Pyreon] The titleTemplate "%s | Acme" goes around the title of the route "/pricing", and its meta.title "Pricing | Acme" has "| Acme" already. Write only the name of the page in meta.title.',
    )
    expect(d?.cause).toContain('The `meta.title` of /pricing is "Pricing | Acme"')
    expect(d?.fix).toContain('Write only the name of the page')
  })

  it('explains a failed Link navigation without onError', () => {
    const d = diagnoseError('[Pyreon Router] The navigation to "/dash" failed. Pass `onError` to createRouter to report it.')
    expect(d?.cause).toContain('/dash')
    expect(d?.fixCode).toContain('onError')
  })

  it('leaves an unrelated router message alone', () => {
    expect(diagnoseError('[Pyreon Router] something else entirely')).toBeNull()
  })
})

// #5112: the redirect cap, as the router writes it (dev and production) and
// in the source-shaped form the catalog gate samples.
describe('diagnoseError — router redirect cap (#5112)', () => {
  it('explains the dev message, naming the target', () => {
    const d = diagnoseError(
      '[Pyreon Router] Navigation to "/a" stopped: more than 10 redirects in one chain. A redirect loop, or guards (middleware, loaders) that navigate to each other.',
    )
    expect(d?.cause).toContain('to /a')
    expect(d?.fixCode).toContain("'/login'")
  })

  it('explains the production message', () => {
    expect(diagnoseError('[Pyreon Router] redirect loop')?.cause).toContain('more than 10 redirects')
  })

  it('leaves an unrelated router message alone', () => {
    expect(diagnoseError('[Pyreon Router] Navigation to "/a" was cancelled')).toBeNull()
  })
})

// #5146: the client's step-loop stop (dev and production) and the dev-only
// warning for an async chain that never commits.
describe('diagnoseError — client navigation loops (#5146)', () => {
  it('explains the dev step-loop message, naming the target', () => {
    const d = diagnoseError(
      '[Pyreon] Navigation to "/next" stopped: guards or afterEach hooks kept starting navigations from one another (/a → /b → /a). Steps that started them: nextPage (/next). A guard, middleware, loader or afterEach that calls push() or replace() should return the path instead, and the navigations must reach a route that stays. See https://pyreon.dev/docs/router#redirect-loops',
    )
    expect(d?.cause).toContain('to /next')
    expect(d?.cause).toContain('11 steps deep')
    expect(d?.fixCode).toContain("'/login'")
  })

  it('explains the production step-loop message', () => {
    const d = diagnoseError('[Pyreon] navigation loop stopped: https://pyreon.dev/docs/router#redirect-loops')
    expect(d?.cause).toContain('was stopped:')
    expect(d?.cause).not.toContain(' to ')
  })

  it('explains the dev-only async-chain warning', () => {
    const d = diagnoseError(
      '[Pyreon] 500 navigations started without one committing (last: /s?q=1 → /s?q=2). If a guard, middleware or loader keeps navigating, return a redirect from it or stop the cycle. If a slider or text input is bound to the URL, debounce it or use @pyreon/url-state. See https://pyreon.dev/docs/router#redirect-loops',
    )
    expect(d?.cause).toContain('does not stop these')
    expect(d?.fix).toContain('debounceMs')
    expect(d?.fixCode).toContain('clearTimeout')
  })

  it('leaves an unrelated navigation message alone', () => {
    expect(diagnoseError('[Pyreon] Navigation to "/a" was cancelled by a guard')).toBeNull()
  })
})

describe('diagnoseError — a page loaded again and again after a reset', () => {
  it('says to name the next page', () => {
    const d = diagnoseError(
      "[Pyreon] The page was loaded 10 times after resetScope('user') and nothing was shown: a guard, a middleware or a loader of it resets, or navigates, each time it runs. Say where to go when nobody is signed in: `await resetScope('user'); return '/login'`.",
    )
    expect(d?.fix).toContain('Say where to go right after the reset')
    expect(d?.fixCode).toContain("return '/login'")
  })
})

describe('diagnoseError — a router that was destroyed', () => {
  it('names the <UserScope> around the provider, and shows it inside', () => {
    const d = diagnoseError(
      '[Pyreon] <RouterProvider> was given a router that was destroyed when an earlier provider left the page: it does not hear the back and forward buttons any more. Make the router where its provider is mounted, or keep the provider on the page (a <UserScope> goes inside it, not around it).',
    )
    expect(d?.cause).toContain('A <UserScope> around the provider')
    expect(d?.fixCode).toContain('<UserScope><Header /></UserScope>')
  })
})

// Node prints the whole source line of a crash, which in minified code is the bundle.
describe('diagnoseError — a log with a very long line', () => {
  const MESSAGE = 'TypeError: props.when is not a function'
  const LONG: Record<string, string> = {
    'one word': 'a'.repeat(100_000),
    'member access': 'a.'.repeat(50_000),
    spaces: ' '.repeat(100_000),
    'open brackets': 'a('.repeat(50_000),
    'minified code': 'function a(b,c){return b.d(c)?e.f(b):(0,g.h)(c,"x")}'.repeat(2_000),
    'words of the catalog': 'Duplicate key defaultValue muted checkbox list row '.repeat(2_000),
  }

  it.each(Object.entries(LONG))('%s: answers at once, with the cause of the message after it', (_, line) => {
    const start = performance.now()
    expect(diagnoseError(`file.js:1\n${line}\n${MESSAGE}`)?.cause).toBe(diagnoseError(MESSAGE)?.cause)
    expect(diagnoseError(line)).toBeNull()
    expect(performance.now() - start).toBeLessThan(1_000)
  })

  // The cut is not the only guard: these patterns read a line once.
  it.each(['a'.repeat(50_000), 'a.'.repeat(25_000), ' '.repeat(50_000)])('no pattern takes the square of a line of one kind', (line) => {
    const start = performance.now()
    for (const { pattern } of ERROR_PATTERNS) expect(line.match(pattern)).toBeNull()
    expect(performance.now() - start).toBeLessThan(1_000)
  })

  it('reads the first 1000 characters of a line', () => {
    expect(diagnoseError(`${' '.repeat(900)}${MESSAGE}`)).not.toBeNull()
    expect(diagnoseError(`${' '.repeat(1_000)}${MESSAGE}`)).toBeNull()
  })
})

describe('diagnoseError — <Async> got the data instead of its source', () => {
  it('names what `of` takes', () => {
    const result = diagnoseError(
      '[Pyreon] <Async> got undefined in `of`, which is not an async source. `of` takes the source itself.',
    )
    expect(result?.cause).toContain('It got undefined')
    expect(result?.fixCode).toContain('of={todos}')
  })

  it('a missing query read by hand is a different entry', () => {
    const result = diagnoseError("Cannot read properties of undefined (reading 'isPending')")
    expect(result?.cause).toContain('`isPending`')
    expect(result?.cause).not.toContain('`of`')
  })

  it('does not match other messages about <Async>', () => {
    expect(diagnoseError('[Pyreon] <Async> received an error but has no `error` prop')?.cause ?? '').not.toContain('SOURCE')
  })
})
