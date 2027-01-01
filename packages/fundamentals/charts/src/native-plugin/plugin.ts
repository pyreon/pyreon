import { CHARTS_PLUGIN_NAME, CHART_HANDLE_TYPE, chartHandleSeriesKey } from './names'
import { CHART_ENGINE_DECLARED_NAMES, CHART_ENGINE_STRUCTS } from './engine-structs'
import { forEachExpr, inSourceOrder, type CompilerModule, type CompilerPlugin, type DeclEmitter, type DeclIR, type ElementLowering, type EmitContext, type ExprIR, type ExtDecl, type MemberCallLowering, type MemberCallSite, type ParseRefinement, type ScopeProvider } from '@pyreon/native-compiler/plugin-api'
import {
  ACCESSOR_CHART_HOSTS,
  GRAMMAR_CONFIG_TAGS,
  isChartHostTag,
  CHART_HOSTS,
  FRAME_CHART_HOSTS,
  chartActionFields,
  chartHostTags,
  chartThemeScope,
  colorModeScope,
} from './hosts'
import type { RawChartTheme } from './hosts'
import { chartsStubs } from './stubs'
import { emitKotlinChartElement } from './kotlin'
import { emitSwiftChartElement } from './swift'

const ENTRYPOINTS = new Set([
  '@pyreon/charts',
  '@pyreon/charts/engine',
  '@pyreon/charts/option',
  '@pyreon/charts/svg',
])
const ENGINE_NAMES = new Set(CHART_ENGINE_DECLARED_NAMES)
/** The generated engine's STRUCTS — declared by the runtime, so a helper typed against one (`(c: TooltipContent) => string`) resolves on the target. */
const ENGINE_STRUCT_NAMES: readonly string[] = CHART_ENGINE_STRUCTS.map((s) => s.name)

/** The chart props whose value is called as `(Double) -> String`. */
const CHART_FORMATTER_PROPS: ReadonlySet<string> = new Set(['format', 'xFormat', 'yFormat', 'y2Format'])

/**
 * A chart formatter (`<Axis format={kg}>`, `<PlotChart format xFormat
 * y2Format>`) is called with a Double on both targets, so the named function it
 * points at must take one: `function kg(v: number)` otherwise lowers its
 * parameter to Int and the chart slot `(Double) -> String` rejects it — on BOTH
 * targets, with no warning. The slot is the evidence. Runs during parse (a
 * `refineParse`, not a `transformIR`) because the helper's return type is
 * inferred over the widened parameter.
 */
const widenChartFormatterParams: ParseRefinement = ({ components, helperFns }) => {
  const widen = (name: string, locals: DeclIR[]): void => {
    const fn =
      locals.find((d): d is Extract<DeclIR, { kind: 'function' }> => d.kind === 'function' && d.name === name) ??
      helperFns.find((h) => h.name === name)
    if (fn === undefined || fn.params.length !== 1) return
    const p = fn.params[0]!
    if (p.type.kind === 'number' && p.type.float !== true) p.type = { kind: 'number', float: true }
  }
  for (const c of components) {
    forEachExpr(c.returnExpr, (n) => {
      if (n.kind !== 'jsx-element') return
      if (!isChartHostTag(n.tag) && !GRAMMAR_CONFIG_TAGS.includes(n.tag) && n.tag !== 'Chart') return
      for (const a of n.attrs) {
        if (a.kind === 'attr' && CHART_FORMATTER_PROPS.has(a.name) && a.value.kind === 'identifier') widen(a.value.name, c.decls)
      }
    })
  }
}

export { CHARTS_PLUGIN_NAME, CHART_HANDLE_TYPE, chartHandleSeriesKey }

/**
 * True for a `const chart = createChartHandle()` declaration. The `<PlotChart
 * handle={chart}>` host is element lowering that still lives in the core, so the
 * core asks whether the binding it was given IS a handle — and it learns that
 * from the component's declarations (`PluginScope.declByName`), never from a
 * plugin's private state.
 */
export function isChartHandleDecl(d: DeclIR): d is ExtDecl {
  return d.kind === 'ext' && d.plugin === CHARTS_PLUGIN_NAME && d.type === CHART_HANDLE_TYPE
}

const chartCalls = Object.freeze({
  createChartHandle: () => ({ type: CHART_HANDLE_TYPE }),
})

const dispatchWarning = (handle: string): string =>
  `<${handle}.dispatch>: native needs an inline action object with a literal \`type\` ({ type: 'select', index: 2 }); the call is skipped.`

/** The `ChartActionInput` of an action: its parts in the runtime's order, evaluated in the order the action writes them. */
function actionInput(target: 'swift' | 'kotlin', action: ExprIR, parts: Readonly<Record<string, string>>): string {
  const fields = action.kind === 'object' ? action.fields : []
  const values = inSourceOrder(target, fields.map((f) => ({ key: f.name, value: f.value })))
  const args = Object.entries(parts).map(([name, text]) => `${name}${target === 'swift' ? ':' : ' ='} ${values.of(name, text)}`)

  return values.call(`ChartActionInput(${args.join(', ')})`)
}

/** `chart.dispatch({ type, … })` → the crossing reducer's full `ChartActionInput`. */
const chartHandleDispatch: MemberCallLowering = Object.freeze({
  swift(call: MemberCallSite, ctx: EmitContext) {
    const f = chartActionFields(call.args[0])
    if (f === null) {
      ctx.warn(dispatchWarning(call.receiver.name))
      return '()'
    }
    const int = (x: ExprIR | undefined): string => (x === undefined ? '-1' : `Int(${ctx.expr(x)})`)
    const dbl = (x: ExprIR | undefined, d: string): string => (x === undefined ? d : `Double(${ctx.expr(x)})`)
    const areas = f.areas === undefined ? '[]' : ctx.exprAs({ kind: 'array', element: { kind: 'typeRef', name: 'BrushArea', args: [] } }, f.areas)
    const action = actionInput('swift', call.args[0]!, {
      type: ctx.expr(f.type!),
      index: int(f.index),
      series: int(f.series),
      start: dbl(f.start, '0.0'),
      end: dbl(f.end, '1.0'),
      brushType: f.brushType === undefined ? '""' : ctx.expr(f.brushType),
      areas,
    })

    return `${ctx.ident(call.receiver.name)}.dispatch(${action})`
  },
  kotlin(call: MemberCallSite, ctx: EmitContext) {
    const f = chartActionFields(call.args[0])
    if (f === null) {
      ctx.warn(dispatchWarning(call.receiver.name))
      return 'Unit'
    }
    const kind = (x: ExprIR): string => {
      const t = ctx.inferType(x)
      if (t.kind === 'typeRef' && t.name === 'Double') return 'double'
      if (t.kind === 'typeRef' && t.name === 'Int') return 'int'
      if (t.kind !== 'number') return 'other'

      return t.float === true ? 'double' : 'int'
    }
    // A value already of the target type is not converted again (kotlinc: "redundant call of conversion method").
    const int = (x: ExprIR | undefined): string =>
      x === undefined ? '-1L' : kind(x) === 'int' ? ctx.expr(x) : `(${ctx.expr(x)}).toLong()`
    const dbl = (x: ExprIR | undefined, d: string): string =>
      x === undefined ? d : kind(x) === 'double' ? ctx.expr(x) : `(${ctx.expr(x)}).toDouble()`
    const areas = f.areas === undefined ? 'listOf()' : ctx.exprAs({ kind: 'array', element: { kind: 'typeRef', name: 'BrushArea', args: [] } }, f.areas)
    const action = actionInput('kotlin', call.args[0]!, {
      type: ctx.expr(f.type!),
      index: int(f.index),
      series: int(f.series),
      start: dbl(f.start, '0.0'),
      end: dbl(f.end, '1.0'),
      brushType: f.brushType === undefined ? '""' : ctx.expr(f.brushType),
      areas,
    })

    return `${ctx.ident(call.receiver.name)}.dispatch(${action})`
  },
})

const chartHandleDecl = Object.freeze<DeclEmitter>({
  // Hashed by `moduleTag` as the `chart-handle` kind it was before it became a plugin declaration.
  legacyKind: 'chart-handle',
  swift: (d, ctx) =>
    // A handle with no chart bound to it counts zero series.
    `@State private var ${ctx.ident(d.name)} = PyreonChartHandle(seriesCount: ${ctx.deferred(chartHandleSeriesKey(ctx.ident(d.name)), '0')})`,
  kotlin: (d, ctx) => `val ${ctx.ident(d.name)} = remember { PyreonChartHandle() }`,
})

/**
 * Every chart host (and the grammar's mark / config tags, so a stray one warns
 * instead of emitting a phantom component), claimed when imported from
 * `@pyreon/charts`. Both targets lower here — the emitters sit beside this file
 * (`charts/swift*.ts`, `charts/kotlin*.ts`) and read the compiler only through
 * the `EmitContext` facade.
 */
const chartHostLowering: ElementLowering = Object.freeze({
  module: CHARTS_PLUGIN_NAME,
  tags: Object.freeze(chartHostTags()),
  emit: Object.freeze({ swift: emitSwiftChartElement, kotlin: emitKotlinChartElement }),
})

/**
 * `@pyreon/charts` on native. Runtime-provided chart structs participate in
 * inference, but are not emitted; `createChartHandle()` lowers to a
 * PyreonChartHandle — observable fields the bound `<PlotChart handle>` reads and
 * writes, and a `dispatch` that runs the crossing reducer. The `dispatch` call
 * lowers HERE (`memberCalls`), and so does the `<PlotChart handle>` host binding
 * (it asks the component's declarations whether the name is a handle and, on
 * Swift, resolves the handle's deferred series count).
 */
/**
 * The compile-time colour scope the chart hosts read. `<PyreonUI mode>` and
 * `<ColorModeProvider mode>` pin the framework-wide mode (a literal `"light"` /
 * `"dark"`; anything else keeps the platform scheme), and `<ChartThemeProvider>`
 * layers a theme over it. The core opens and closes the scope around the
 * element's children; what it IS belongs here, as the resolved chart theme.
 */
const chartScopes: readonly ScopeProvider[] = Object.freeze([
  {
    module: '@pyreon/ui-core',
    tags: ['PyreonUI', 'PyreonUIProvider'],
    // A reactive `<PyreonUI mode>` keeps the platform scheme silently, as it always has.
    enter: (el, { warn, outer }) => colorModeScope(el, warn, outer as RawChartTheme | undefined, false),
  },
  {
    module: '@pyreon/core',
    tags: ['ColorModeProvider'],
    enter: (el, { warn, outer }) => colorModeScope(el, warn, outer as RawChartTheme | undefined),
  },
  {
    module: CHARTS_PLUGIN_NAME,
    tags: ['ChartThemeProvider'],
    transparent: true,
    enter: (el, { warn, outer }) => chartThemeScope(el, warn, outer as RawChartTheme | undefined),
  },
])

export const chartsPlugin: CompilerPlugin<never> = Object.freeze({
  name: CHARTS_PLUGIN_NAME,
  apiVersion: 2,
  calls: chartCalls,
  runtimeTypes: Object.freeze(ENGINE_STRUCT_NAMES),
  refineParse: widenChartFormatterParams,
  elements: Object.freeze([chartHostLowering]),
  scopes: chartScopes,
  stubs: chartsStubs,
  decls: Object.freeze({ [CHART_HANDLE_TYPE]: chartHandleDecl }),
  memberCalls: Object.freeze({ dispatch: chartHandleDispatch }),
  unlowered: Object.freeze({
    '@pyreon/charts': Object.freeze({
      advice:
        'Most `@pyreon/charts` hosts lower to a native PyreonChartCanvas over the generated engine — PieChart/FunnelChart/GaugeChart/CandlestickChart/HeatmapChart/RadarChart/PlotChart/SankeyChart/GraphChart/TreemapChart/SunburstChart/TreeChart/RiverChart/GanttChart/PolarChart/CalendarChart/ParallelChart/BoxplotChart. MapChart lowers from a PRECOMPUTED `GeoShape[]` const — the map registry, raw GeoJSON and `geoShapes()` itself stay web and warn by name (project once on the web or in a build step). The theme lowers per chart (`theme={chartThemes.dark}` / `theme={{ palette: palettes.okabeIto }}`) and `<ChartThemeProvider mode theme>` is a compile-time scope its chart children inherit (a literal `mode` / `theme`; a reactive mode cannot be read at compile time and warns); anything else stays web — keep it in a `<Web>` branch',
      supported: Object.freeze([

        // DERIVED from the registries that actually do the lowering, rather
        // than re-typed. The two disagreed the moment a host was added:
        // `<ChordChart>` emitted a correct `renderChord(layoutChord(…))` AND
        // warned that it "has NO native lowering", because it was in
        // CHART_HOSTS and not in this list. A warning that contradicts the
        // emit beside it is worse than either being wrong alone — a reader
        // cannot tell which half to believe.
        ...Object.keys(CHART_HOSTS),
        ...Object.keys(ACCESSOR_CHART_HOSTS),
        ...Object.keys(FRAME_CHART_HOSTS),
        'MapChart',
        // A host's `visualMap={visualMap({ … })}` runs the engine's own builder at compile time (hosts.ts `chartVisualMap`).
        'visualMap',
        // A mark's `fill={fillBy('field')}` / `fill={shadeBy('field', …)}` is data the engine colours from (hosts.ts `plotFillSpec`).
        'fillBy',
        'shadeBy',
        // Theme surface: the provider is a TRANSPARENT wrapper on native (its
        // children render; per-chart `theme` props do the theming there), and
        // `chartThemes` / `palettes` are compiler-known constants a `theme`
        // literal resolves at compile time (hosts.ts CHART_THEMES /
        // NAMED_PALETTES).
        'ChartThemeProvider',
        // The imperative handle lowers to a PyreonChartHandle (its `dispatch` runs the crossing reducer).
        ...Object.keys(chartCalls),
        'chartThemes',
        'palettes',
        // The grammar: <Chart> desugars to <PlotChart marks>; its mark/config children are consumed by that desugar.
        'Chart',
        'Bar',
        'Line',
        'Area',
        'Dot',
        'Rule',
        'Axis',
        'Tooltip',
        'Legend',
        'Zoom',
        'Toolbox',
        'Label',
        // The family marks: <Chart> with one of these desugars to the row-array host it names.
        'Arc',
        'Stage',
        'Cell',
        'Candle',
        // The scale switches and the binned mark: `<Scale>` desugars to spec
        // fields, `<Histogram>` warns by name in the desugar (the row
        // reshape is web-side) — neither is a missing symbol.
        'Scale',
        'Histogram',
        // The indicator marks desugar to the array form's `sma` / `ema` /
        // `trend` / `...bollinger` calls, which the emitters lower.
        'Sma',
        'Ema',
        'Trend',
        'Bollinger',
        'channel',
        // Mark + curve constructors consumed INLINE inside a `marks={[...]}`
        // array literal — the structural marks-array pass (hosts.ts /
        // emit{Swift,Kotlin}.ts's PLOT_MARK_KINDS + the special-cased
        // `bubble` handling) recognizes and lowers these; without this
        // entry the generic web-only-import check ALSO flagged every one
        // of them as "has NO native lowering", duplicating (and
        // contradicting) the structural pass's own, more specific report.
        'area',
        'bars',
        'bubble',
        'groupedBars',
        'line',
        'points',
        'stackedBars',
        'waterfall',
        'stackedArea',
        'band',
        // Indicator marks — derived series over the crossing arithmetic in
        // `indicator-values.ts` (`sma` → `smaValues`).
        'sma',
        'ema',
        'trend',
        // The one that arrives as an array SPREAD, expanded to its two
        // Series by the emitters.
        'bollinger',
        'StackedArea',
        'Band',
        'smooth',
        'step',
        // Scale descriptors: `<Axis scale={sqrt()}>` / `<Scale x={log()}>` desugar (hosts.ts `scaleAttr`) to the engine's `ScaleView`, built from the compile-time literal.
        'sqrt',
        'symlog',
        'log',
        // Engine arithmetic that crosses verbatim (bin.ts is in ENGINE_FILES).
        'binValues',
        // Decimation, same shape (decimate-values.ts is in ENGINE_FILES). NOT
        // `lttb`: that one takes `Pt[]`, which is why the arithmetic was split
        // out of it — it genuinely stays web and must keep warning by name.
        'lttbIndices',
        'minMaxBuckets',
        // Formatter constructors — a chart's `format`/`xFormat`/`yFormat`/
        // `y2Format` prop lowers a bare name (`plain`, `compact`) or a
        // factory CALL (`fixed(2)`, `currency("$", 2)`, `percent(1)`) via
        // `swift{,Kotlin}ChartFormatter` — same false-positive shape as the
        // mark constructors above.
        'compact',
        'currency',
        'date',
        'fixed',
        'percent',
        'plain',
      ]),
    }),
  }),
  prepareIR(module: CompilerModule) {
    if (!module.imports.some((source) => ENTRYPOINTS.has(source))) return
    const declared = [...module.structs.map((s) => s.name), ...module.enums.map((e) => e.name)]
    for (const name of [...new Set(declared.filter((n) => ENGINE_NAMES.has(n)))].sort()) {
      module.warnings.push(
        `\`${name}\` is also the name of a type in the generated chart engine, and this file uses \`@pyreon/charts\` — your declaration SHADOWS the engine's, ` +
          `so the native build fails (\`invalid redeclaration of '${name}'\` in the compile gates; a type mismatch at every engine call in an app). Rename yours.`,
      )
    }
    module.structs = [...module.structs, ...CHART_ENGINE_STRUCTS]
  },
})
