import { exportRolesError } from './export-roles'
import { NATIVE_COMPILER_PLUGIN_API_V2, SUPPORTED_PLUGIN_API_VERSIONS } from './plugin'

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry.trim() !== '')

function assertElementLowering(plugin: string, value: unknown): void {
  const lowering = value as Record<string, unknown> | null
  if (
    !lowering ||
    typeof lowering !== 'object' ||
    typeof lowering.module !== 'string' ||
    !lowering.module.trim() ||
    !isStringArray(lowering.tags) ||
    lowering.tags.length === 0
  ) {
    throw new Error(
      `[Pyreon] Plugin "${plugin}" element lowering needs a nonempty module string and a nonempty tags array of strings.`,
    )
  }
  const { retag, emit, styleBase, aliasable } = lowering
  if (retag !== undefined && typeof retag !== 'function') {
    throw new Error(
      `[Pyreon] Plugin "${plugin}" element lowering for ${lowering.module} retag must be a function.`,
    )
  }
  if (emit !== undefined) {
    const targets = emit as Record<string, unknown> | null
    if (
      !targets ||
      typeof targets !== 'object' ||
      (targets.swift !== undefined && typeof targets.swift !== 'function') ||
      (targets.kotlin !== undefined && typeof targets.kotlin !== 'function')
    ) {
      throw new Error(
        `[Pyreon] Plugin "${plugin}" element lowering for ${lowering.module} emit must be an object with swift and/or kotlin functions.`,
      )
    }
  }
  if (retag === undefined && emit === undefined) {
    throw new Error(
      `[Pyreon] Plugin "${plugin}" element lowering for ${lowering.module} needs a retag or an emit — a lowering with neither claims tags and does nothing.`,
    )
  }
  if (aliasable !== undefined && typeof aliasable !== 'boolean') {
    throw new Error(
      `[Pyreon] Plugin "${plugin}" element lowering for ${lowering.module} aliasable must be a boolean.`,
    )
  }
  if (styleBase !== undefined && typeof styleBase !== 'boolean') {
    throw new Error(
      `[Pyreon] Plugin "${plugin}" element lowering for ${lowering.module} styleBase must be a boolean.`,
    )
  }
}

/**
 * The fields added after the first protocol cut. Shared by `createCompiler`
 * (which keeps its own older checks verbatim) and the CLI loader, so a plugin
 * that is malformed fails with the SAME message in both places.
 */
export function assertPluginExtensions(name: string, plugin: object): void {
  const {
    services,
    elements,
    scopes,
    stubs,
    calls,
    intrinsicCalls,
    constants,
    statementCalls,
    patternCalls,
    declCalls,
    declConstructs,
    tier2Calls,
    decls,
    memberCalls,
    receivers,
    functions,
    memberReads,
    identifiers,
    intrinsics,
    refModifiers,
    prepareEmit,
    intrinsicAdvice,
    propsTypes,
    unlowered,
    runtimeTypes,
    refineParse,
    scanModule,
    rewriteElement,
    requestSources,
    destructureCalls,
    componentOnlyCalls,
    exportRoles,
    persistence,
    topLevel,
    items,
    methodCalls,
    callExprs,
    exprs,
    refineStructs,
    finishModule,
    webHosts,
    modules,
    requires,
    builtIn,
  } = plugin as Record<string, unknown>
  if (
    constants !== undefined &&
    (typeof constants !== 'function' || !isStringArray(modules) || modules.length === 0)
  ) {
    throw new Error(`[Pyreon] Plugin "${name}" constants needs a function and nonempty modules.`)
  }
  const rolesError = exportRoles === undefined ? undefined : exportRolesError(exportRoles, modules)
  if (rolesError !== undefined) throw new Error(`[Pyreon] Plugin "${name}" ${rolesError}`)
  if (intrinsicCalls !== undefined) {
    if (
      !intrinsicCalls ||
      typeof intrinsicCalls !== 'object' ||
      Array.isArray(intrinsicCalls) ||
      Object.values(intrinsicCalls).some(
        (operation) => operation !== 'signal' && operation !== 'computed',
      )
    ) {
      throw new Error(
        `[Pyreon] Plugin "${name}" intrinsicCalls must map names to "signal" or "computed".`,
      )
    }
  }
  if (services !== undefined) {
    if (!services || typeof services !== 'object' || Array.isArray(services)) {
      throw new Error(`[Pyreon] Plugin "${name}" services must be an object keyed by hook name.`)
    }
    for (const [hook, spec] of Object.entries(services)) {
      const entry = spec as { swift?: unknown; kotlin?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.swift !== 'string' ||
        !entry.swift.trim() ||
        !isStringArray(entry.kotlin) ||
        entry.kotlin.length === 0
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" service "${hook}" needs a nonempty swift string and a nonempty kotlin string array.`,
        )
      }
    }
  }
  if (elements !== undefined) {
    if (!Array.isArray(elements)) {
      throw new Error(`[Pyreon] Plugin "${name}" elements must be an array of element lowerings.`)
    }
    for (const entry of elements as unknown[]) assertElementLowering(name, entry)
  }
  if (scopes !== undefined) {
    if (!Array.isArray(scopes)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" scopes must be an array of colour-scope providers.`,
      )
    }
    for (const entry of scopes as unknown[]) {
      const provider = entry as Record<string, unknown> | null
      if (
        !provider ||
        typeof provider !== 'object' ||
        typeof provider.module !== 'string' ||
        !provider.module.trim() ||
        !isStringArray(provider.tags) ||
        provider.tags.length === 0 ||
        typeof provider.enter !== 'function' ||
        (provider.transparent !== undefined && typeof provider.transparent !== 'boolean')
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" colour-scope provider needs a nonempty module string, a nonempty tags array of strings and an enter function.`,
        )
      }
    }
  }
  if (stubs !== undefined) {
    const entry = stubs as { swift?: unknown; kotlin?: unknown } | null
    if (
      !entry ||
      typeof entry !== 'object' ||
      (entry.swift !== undefined && typeof entry.swift !== 'function') ||
      (entry.kotlin !== undefined && typeof entry.kotlin !== 'function')
    ) {
      throw new Error(
        `[Pyreon] Plugin "${name}" stubs must be an object with swift and/or kotlin functions.`,
      )
    }
  }
  for (const [position, entries] of Object.entries({ calls, statementCalls, patternCalls })) {
    if (entries === undefined) continue
    if (!entries || typeof entries !== 'object' || Array.isArray(entries))
      throw new Error(`[Pyreon] Plugin "${name}" ${position} must be an object keyed by hook name.`)
    for (const [hook, recognizer] of Object.entries(entries)) {
      if (typeof recognizer !== 'function')
        throw new Error(`[Pyreon] Plugin "${name}" call "${hook}" must be a recognizer function.`)
    }
  }
  if (decls !== undefined) {
    if (!decls || typeof decls !== 'object' || Array.isArray(decls)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" decls must be an object keyed by declaration type.`,
      )
    }
    for (const [type, emitter] of Object.entries(decls)) {
      const features = emitter as Record<string, unknown> | null
      for (const feature of ['lifecycleOnly', 'usesColorScheme', 'usesSizeClass', 'legacyName', 'snapshot']) {
        if (features?.[feature] !== undefined && typeof features[feature] !== 'boolean')
          throw new Error(`[Pyreon] Plugin "${name}" decl "${type}" ${feature} must be a boolean.`)
      }
      if (features?.root !== undefined) {
        const root = features.root as Record<string, unknown> | null
        if (
          !root ||
          typeof root !== 'object' ||
          Array.isArray(root) ||
          ['swift', 'kotlin'].some(
            (target) => root[target] !== undefined && typeof root[target] !== 'function',
          )
        )
          throw new Error(
            `[Pyreon] Plugin "${name}" decl "${type}" root needs swift and/or kotlin wrapper functions.`,
          )
      }
      const entry = emitter as { swift?: unknown; kotlin?: unknown; legacyKind?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.swift !== 'function' ||
        typeof entry.kotlin !== 'function' ||
        (entry.legacyKind !== undefined && typeof entry.legacyKind !== 'string')
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" decl "${type}" needs swift and kotlin emitter functions.`,
        )
      }
      const extensions = entry as typeof entry & {
        iteration?: unknown
        rename?: unknown
        valueBinding?: unknown
        shared?: unknown
        state?: unknown
        lifecycle?: { earlyOrder?: unknown; midOrder?: unknown; tailOrder?: unknown }
      }
      for (const key of ['iteration', 'rename'] as const) {
        if (extensions[key] !== undefined && typeof extensions[key] !== 'function')
          throw new Error(`[Pyreon] Plugin "${name}" decl "${type}" ${key} must be a function.`)
      }
      if (extensions.valueBinding !== undefined) {
        const binding = extensions.valueBinding as { swift?: unknown; kotlin?: unknown } | null
        if (
          !binding ||
          typeof binding !== 'object' ||
          typeof binding.swift !== 'function' ||
          typeof binding.kotlin !== 'function'
        )
          throw new Error(
            `[Pyreon] Plugin "${name}" decl "${type}" valueBinding needs swift and kotlin functions.`,
          )
      }
      const { shared } = extensions
      if (shared !== undefined) {
        const parts = shared as { calls?: unknown; swift?: unknown; kotlin?: unknown } | null
        const known = new Set(Object.keys((calls as object | undefined) ?? {}))
        if (!isStringArray(parts?.calls) || !parts.calls.every((call) => known.has(call)) || typeof parts.swift !== 'function' || typeof parts.kotlin !== 'function') {
          throw new Error(`[Pyreon] Plugin "${name}" decl "${type}" shared needs swift and kotlin functions, and calls that name the plugin's own calls.`)
        }
      }
      if (extensions.state !== undefined) {
        const state = extensions.state as { property?: unknown; changedBy?: unknown } | null
        if (typeof state?.property !== 'string' || !/^[A-Za-z_]\w*$/.test(state.property) || (state.changedBy !== undefined && !isStringArray(state.changedBy))) {
          throw new Error(`[Pyreon] Plugin "${name}" decl "${type}" state needs the name of a property, and changedBy a list of method names.`)
        }
      }
      const early = extensions.lifecycle?.earlyOrder
      if (
        early !== undefined &&
        (typeof early !== 'number' ||
          !Number.isFinite(early) ||
          extensions.lifecycle?.midOrder !== undefined ||
          extensions.lifecycle?.tailOrder !== undefined)
      )
        throw new Error(
          `[Pyreon] Plugin "${name}" decl "${type}" earlyOrder must be finite and cannot coexist with midOrder or tailOrder.`,
        )
    }
  }
  if (
    [calls, statementCalls, patternCalls].some(
      (entries) => entries !== undefined && Object.keys(entries as object).length > 0,
    ) &&
    decls === undefined
  ) {
    throw new Error(
      `[Pyreon] Plugin "${name}" declares calls but no decls — a recognizer returns a declaration type that needs an emitter (a plugin whose recognizers only return signals declares \`decls: {}\`).`,
    )
  }
  if (memberCalls !== undefined) {
    if (!memberCalls || typeof memberCalls !== 'object' || Array.isArray(memberCalls)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" memberCalls must be an object keyed by method name.`,
      )
    }
    for (const [method, lowering] of Object.entries(memberCalls)) {
      const entry = lowering as { swift?: unknown; kotlin?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.swift !== 'function' ||
        typeof entry.kotlin !== 'function'
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" memberCall "${method}" needs swift and kotlin functions.`,
        )
      }
    }
    if (Object.keys(memberCalls as object).length > 0 && decls === undefined) {
      throw new Error(
        `[Pyreon] Plugin "${name}" declares memberCalls but no decls — a member call is only claimed on a binding one of the plugin's own declarations created.`,
      )
    }
  }
  if (receivers !== undefined) {
    if (!receivers || typeof receivers !== 'object' || Array.isArray(receivers)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" receivers must be an object keyed by declaration type.`,
      )
    }
    for (const [type, lowering] of Object.entries(receivers)) {
      const entry = lowering as { swift?: unknown; kotlin?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        (entry.swift === undefined && entry.kotlin === undefined)
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" receiver "${type}" needs a swift and/or kotlin lowering.`,
        )
      }
    }
    if (Object.keys(receivers as object).length > 0 && decls === undefined) {
      throw new Error(
        `[Pyreon] Plugin "${name}" declares receivers but no decls — a receiver lowering is only reached from a binding one of the plugin's own declarations created.`,
      )
    }
  }
  if (functions !== undefined) {
    if (!functions || typeof functions !== 'object' || Array.isArray(functions)) {
      throw new Error(`[Pyreon] Plugin "${name}" functions must be an object keyed by name.`)
    }
    for (const [key, lowering] of Object.entries(functions)) {
      const entry = lowering as { swift?: unknown; kotlin?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        (entry.swift === undefined && entry.kotlin === undefined)
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" function "${key}" needs a swift and/or kotlin function.`,
        )
      }
    }
  }
  if (identifiers !== undefined) {
    if (!identifiers || typeof identifiers !== 'object' || Array.isArray(identifiers)) {
      throw new Error(`[Pyreon] Plugin "${name}" identifiers must be an object keyed by name.`)
    }
    for (const [key, lowering] of Object.entries(identifiers)) {
      const entry = lowering as { swift?: unknown; kotlin?: unknown } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        (entry.swift === undefined && entry.kotlin === undefined)
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" identifier "${key}" needs a swift and/or kotlin function.`,
        )
      }
    }
  }
  if (memberReads !== undefined) {
    const entry = memberReads as { swift?: unknown; kotlin?: unknown } | null
    if (
      !entry ||
      typeof entry !== 'object' ||
      (entry.swift === undefined && entry.kotlin === undefined)
    ) {
      throw new Error(`[Pyreon] Plugin "${name}" memberReads needs a swift and/or kotlin function.`)
    }
  }
  if (refModifiers !== undefined) {
    const entry = refModifiers as { swift?: unknown; kotlin?: unknown } | null
    if (
      !entry ||
      typeof entry !== 'object' ||
      (entry.swift === undefined && entry.kotlin === undefined) ||
      (entry.swift !== undefined && typeof entry.swift !== 'function') ||
      (entry.kotlin !== undefined && typeof entry.kotlin !== 'function')
    ) {
      throw new Error(
        `[Pyreon] Plugin "${name}" refModifiers must be an object with swift and/or kotlin functions.`,
      )
    }
  }
  if (intrinsics !== undefined) {
    if (!Array.isArray(intrinsics)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" intrinsics must be an array of intrinsic lowerings.`,
      )
    }
    for (const entry of intrinsics as unknown[]) {
      const lowering = entry as { tags?: unknown; applies?: unknown; emit?: unknown } | null
      if (
        !lowering ||
        typeof lowering !== 'object' ||
        !isStringArray(lowering.tags) ||
        lowering.tags.length === 0 ||
        typeof lowering.applies !== 'function' ||
        !lowering.emit ||
        typeof lowering.emit !== 'object'
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" intrinsic lowering needs a nonempty tags array, an applies function and an emit object.`,
        )
      }
    }
  }
  if (webHosts !== undefined && typeof webHosts !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" webHosts must be a function returning web-host files.`)
  }
  if (prepareEmit !== undefined && typeof prepareEmit !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" prepareEmit must be a synchronous function.`)
  }
  if (
    intrinsicAdvice !== undefined &&
    (typeof intrinsicAdvice !== 'string' || !intrinsicAdvice.trim())
  ) {
    throw new Error(`[Pyreon] Plugin "${name}" intrinsicAdvice must be a nonempty string.`)
  }
  if (propsTypes !== undefined) {
    if (!propsTypes || typeof propsTypes !== 'object' || Array.isArray(propsTypes)) {
      throw new Error(`[Pyreon] Plugin "${name}" propsTypes must be an object keyed by type name.`)
    }
    for (const [type, resolver] of Object.entries(propsTypes)) {
      if (!resolver || typeof (resolver as { resolve?: unknown }).resolve !== 'function') {
        throw new Error(`[Pyreon] Plugin "${name}" propsTypes "${type}" needs a resolve function.`)
      }
    }
  }
  if (unlowered !== undefined) {
    if (!unlowered || typeof unlowered !== 'object' || Array.isArray(unlowered)) {
      throw new Error(`[Pyreon] Plugin "${name}" unlowered must be an object keyed by module.`)
    }
    for (const [module, spec] of Object.entries(unlowered)) {
      const entry = spec as {
        advice?: unknown
        supported?: unknown
        dropped?: unknown
        unsupported?: unknown
      } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.advice !== 'string' ||
        !entry.advice.trim() ||
        (entry.supported !== undefined && !isStringArray(entry.supported)) ||
        (entry.dropped !== undefined && !isStringArray(entry.dropped)) ||
        (entry.unsupported !== undefined && !isStringArray(entry.unsupported))
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" unlowered "${module}" needs a nonempty advice string and, optionally, a supported array of strings.`,
        )
      }
    }
  }
  if (refineParse !== undefined && typeof refineParse !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" refineParse must be a synchronous function.`)
  }
  if (scanModule !== undefined && typeof scanModule !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" scanModule must be a synchronous function.`)
  }
  if (requestSources !== undefined) {
    if (!Array.isArray(requestSources)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" requestSources must be an array of request sources.`,
      )
    }
    for (const entry of requestSources as unknown[]) {
      const source = entry as { has?: unknown; resolve?: unknown } | null
      if (
        !source ||
        typeof source !== 'object' ||
        typeof source.has !== 'function' ||
        typeof source.resolve !== 'function'
      ) {
        throw new Error(`[Pyreon] Plugin "${name}" request source needs has and resolve functions.`)
      }
    }
  }
  for (const [field, value] of [
    ['topLevel', topLevel],
    ['refineStructs', refineStructs],
    ['finishModule', finishModule],
  ] as const) {
    if (value !== undefined && typeof value !== 'function') {
      throw new Error(`[Pyreon] Plugin "${name}" ${field} must be a synchronous function.`)
    }
  }
  for (const [field, value, what] of [
    ['items', items, 'a swift and a kotlin function'],
    ['exprs', exprs, 'a swift and a kotlin function'],
  ] as const) {
    if (value === undefined) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`[Pyreon] Plugin "${name}" ${field} must be an object keyed by type.`)
    }
    for (const [type, emitter] of Object.entries(value)) {
      const entry = emitter as {
        swift?: unknown
        kotlin?: unknown
        after?: unknown
        legacyList?: unknown
        receivers?: unknown
        typing?: unknown
        element?: unknown
        shared?: unknown
      } | null
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.swift !== 'function' ||
        typeof entry.kotlin !== 'function'
      ) {
        throw new Error(`[Pyreon] Plugin "${name}" ${field}.${type} needs ${what}.`)
      }
      if (
        field === 'items' &&
        entry.after !== undefined &&
        !['bindings', 'models', 'declarations', 'data'].includes(entry.after as string)
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" items.${type}.after must name a supported module emission slot.`,
        )
      }
      // A lane the hash does not have would silently drop the item from `moduleTag`.
      if (
        entry.legacyList !== undefined &&
        entry.legacyList !== 'models' &&
        entry.legacyList !== 'stores' &&
        entry.legacyList !== 'fieldMetas' &&
        entry.legacyList !== 'zodSchemas' &&
        entry.legacyList !== 'features' &&
        entry.legacyList !== 'styledComponents' &&
        entry.legacyList !== 'rocketstyleComponents' &&
        entry.legacyList !== 'attrsComponents'
      ) {
        throw new Error(
          `[Pyreon] Plugin "${name}" ${field}.${type} legacyList must be "models", "stores", "fieldMetas", "zodSchemas", "features", "styledComponents", "rocketstyleComponents" or "attrsComponents".`,
        )
      }
      if (field === 'items' && entry.shared !== undefined && typeof entry.shared !== 'boolean') {
        throw new Error(`[Pyreon] Plugin "${name}" items.${type}.shared must be a boolean.`)
      }
      if (field === 'items' && entry.element !== undefined && typeof entry.element !== 'function') {
        throw new Error(
          `[Pyreon] Plugin "${name}" items.${type}.element must be a synchronous function.`,
        )
      }
      if (field === 'items' && entry.receivers !== undefined) {
        const itemReceivers = entry.receivers as { swift?: unknown; kotlin?: unknown } | null
        if (
          !itemReceivers ||
          typeof itemReceivers !== 'object' ||
          Array.isArray(itemReceivers) ||
          (itemReceivers.swift !== undefined && typeof itemReceivers.swift !== 'function') ||
          (itemReceivers.kotlin !== undefined && typeof itemReceivers.kotlin !== 'function')
        ) {
          throw new Error(
            `[Pyreon] Plugin "${name}" items.${type}.receivers must be an object with swift/kotlin functions.`,
          )
        }
      }
      if (field === 'items' && entry.typing !== undefined) {
        const typing = entry.typing as { fields?: unknown; scopes?: unknown; type?: unknown } | null
        if (
          !typing ||
          typeof typing !== 'object' ||
          Array.isArray(typing) ||
          (typing.fields !== undefined && typeof typing.fields !== 'function') ||
          (typing.scopes !== undefined && typeof typing.scopes !== 'function') ||
          (typing.type !== undefined && typeof typing.type !== 'function')
        ) {
          throw new Error(
            `[Pyreon] Plugin "${name}" items.${type}.typing must be an object with fields/scopes/type functions.`,
          )
        }
      }
    }
  }
  if (methodCalls !== undefined) {
    if (!methodCalls || typeof methodCalls !== 'object' || Array.isArray(methodCalls)) {
      throw new Error(
        `[Pyreon] Plugin "${name}" methodCalls must be an object keyed by method name.`,
      )
    }
    for (const [method, recognizer] of Object.entries(methodCalls)) {
      if (typeof recognizer !== 'function') {
        throw new Error(
          `[Pyreon] Plugin "${name}" methodCalls.${method} must be a synchronous function.`,
        )
      }
    }
  }
  if (persistence !== undefined) {
    const backend = persistence as { swift?: unknown; kotlin?: unknown } | null
    if (
      !backend ||
      typeof backend !== 'object' ||
      typeof backend.swift !== 'function' ||
      typeof backend.kotlin !== 'function'
    ) {
      throw new Error(`[Pyreon] Plugin "${name}" persistence needs swift and kotlin functions.`)
    }
  }
  if (
    tier2Calls !== undefined &&
    (!Array.isArray(tier2Calls) || tier2Calls.some((c) => typeof c !== 'string' || c === ''))
  ) {
    throw new Error(`[Pyreon] Plugin "${name}" tier2Calls must be an array of callee names.`)
  }
  if (declConstructs !== undefined && typeof declConstructs !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" declConstructs must be a synchronous function.`)
  }
  if (declCalls !== undefined && typeof declCalls !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" declCalls must be a synchronous function.`)
  }
  if (rewriteElement !== undefined && typeof rewriteElement !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" rewriteElement must be a synchronous function.`)
  }
  if (callExprs !== undefined && typeof callExprs !== 'function') {
    throw new Error(`[Pyreon] Plugin "${name}" callExprs must be a synchronous function.`)
  }
  for (const [field, value] of [
    ['destructureCalls', destructureCalls],
    ['componentOnlyCalls', componentOnlyCalls],
    ['runtimeTypes', runtimeTypes],
    ['modules', modules],
    ['requires', requires],
  ] as const) {
    if (value !== undefined && !isStringArray(value)) {
      throw new Error(`[Pyreon] Plugin "${name}" ${field} must be an array of nonempty strings.`)
    }
  }
  if (builtIn !== undefined && typeof builtIn !== 'boolean') {
    throw new Error(`[Pyreon] Plugin "${name}" builtIn must be a boolean.`)
  }
}

/**
 * Full shape check for a plugin loaded from outside (a module's default
 * export). `createCompiler` repeats the cheap parts; this exists so the CLI can
 * reject a bad package plugin BEFORE building a compiler, naming the file.
 */
export function assertPluginShape(value: unknown): asserts value is {
  readonly name: string
  readonly apiVersion: typeof NATIVE_COMPILER_PLUGIN_API_V2
} {
  if (!value || typeof value !== 'object') {
    throw new Error('[Pyreon] A native compiler plugin must be an object (the default export).')
  }
  const { name, apiVersion, transformIR, prepareIR, backends } = value as Record<string, unknown>
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error('[Pyreon] Every native compiler plugin needs a nonempty name.')
  }
  if (typeof apiVersion !== 'number' || !SUPPORTED_PLUGIN_API_VERSIONS.includes(apiVersion)) {
    throw new Error(
      `[Pyreon] Native compiler plugin "${name}" requires API ${String(apiVersion)}; this compiler supports API ${SUPPORTED_PLUGIN_API_VERSIONS.join(', ')}. Update the plugin and compiler together.`,
    )
  }
  for (const [phase, fn] of [
    ['transformIR', transformIR],
    ['prepareIR', prepareIR],
  ] as const) {
    if (fn !== undefined && typeof fn !== 'function') {
      throw new Error(`[Pyreon] Plugin "${name}" ${phase} must be a synchronous function.`)
    }
  }
  if (backends !== undefined && !Array.isArray(backends)) {
    throw new Error(`[Pyreon] Plugin "${name}" backends must be an array.`)
  }
  assertPluginExtensions(name, value)
}
