// How `@pyreon/table` crosses to native: `const t = createTableState({ data, columns, pageSize })` lowers to the
// `PyreonTableState` engine both runtimes ship (the dependency-free sort / filter / paginate / select core of the
// web package). The TanStack-backed `useTable` is the web render surface and has no native analogue.
//
// `options.ts` reads the options, `cells.ts` writes what a column shows, `declaration.ts` writes the table.

import { type CallRecognizer, type CompilerPlugin, type ReceiverLowering, type ReceiverSite, unwrapTypeLayers } from '@pyreon/native-compiler/plugin-api'
import { tableDecl } from './declaration'
import { TABLE_PLUGIN_NAME, TABLE_TYPE } from './names'
import { readTableOptions } from './options'
import { tableStubs } from './stubs'

/** The properties the engine exposes as stored values: the web reads them as signals, so the call drops its parentheses. */
const PROPERTY_READS: ReadonlySet<string> = new Set(['page', 'sortColumn', 'sortDirection', 'filterValue'])

/** The options as written. `readTableOptions` reads them once the constants and functions of the file are known. */
const recognizeTable: CallRecognizer = (_call, ctx) => {
  const options = unwrapTypeLayers(ctx.args[0])
  if (options === undefined) return ctx.fail(`createTableState \`${ctx.declName}\`: it has no options. Give it \`data\` and \`columns\`.`)

  return { type: TABLE_TYPE, payload: { options: ctx.expr(options) } as never }
}

/** `t.page()` — a property read on the engine, spelled as the stored value; its METHODS (rows / pageCount / toggleSort / …) keep their parentheses. */
function propertyRead(site: ReceiverSite, ctx: { ident(name: string): string }): string | undefined {
  if (site.kind !== 'call') return undefined
  const { callee, args } = site.expr
  if (
    args.length !== 0 ||
    callee.kind !== 'member' ||
    callee.object.kind !== 'identifier' ||
    callee.object.name !== site.receiver.name ||
    !PROPERTY_READS.has(callee.property)
  ) {
    return undefined
  }
  return `${ctx.ident(callee.object.name)}.${ctx.ident(callee.property)}`
}

const tableReceiver: ReceiverLowering = {
  swift: { expr: propertyRead },
  kotlin: { expr: propertyRead },
}

/**
 * The `@pyreon/table` native plugin. Shipped by `@pyreon/table` itself and discovered from its manifest
 * (`pyreon.native.plugin`) when a source file imports the package.
 */
export const tablePlugin: CompilerPlugin = {
  name: TABLE_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/table'],
  calls: { createTableState: recognizeTable },
  decls: { [TABLE_TYPE]: tableDecl },
  receivers: { [TABLE_TYPE]: tableReceiver },
  // `createTableState` lowers; the TanStack-backed render surface (getRowModel / getVisibleCells / flexRender) does not.
  unlowered: {
    '@pyreon/table': {
      supported: ['createTableState'],
      advice:
        "`createTableState({ data, columns, pageSize })` LOWERS to the native PyreonTableState engine — render its `rows()` with `<For>` + primitives. The TanStack-backed `useTable` (getRowModel / getVisibleCells / flexRender) is the WEB render surface with no native analogue; keep it behind a `<Web>` branch",
    },
  },
  refineParse: readTableOptions,
  stubs: tableStubs,
}
