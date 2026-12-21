/**
 * Table and summary printing for `store-bench.ts`. Nothing here is timed: it
 * runs once in the orchestrator after every child process has finished.
 */
export interface Cell {
  med: number
  ci: [number, number]
}
export interface Row<I extends string> {
  op: string
  cells: Record<I, Cell>
  note?: string
}

const overlaps = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1]

export interface Report<I extends string> {
  banner: string
  /** Library names; the first is Pyreon, the reference for every ratio. */
  impls: readonly I[]
  rows: Row<I>[]
  /** Fresh processes per (op × library) cell. */
  processes: number
  /** Timed windows per process. */
  windows: number
  sink: number
}

export function printReport<I extends string>(report: Report<I>): void {
  const { banner, impls, rows, processes, windows, sink } = report
  const ref = impls[0] as I
  console.log(banner)
  console.log(
    `=== @pyreon/store vs ${impls.slice(1).join(' / ')} (${process.platform}/${process.arch}, NODE_ENV=production, per-(op×impl) isolated processes, median ns/op, 🤝 = CI95 overlap with Pyreon) ===\n`,
  )
  const pad = (s: string, n: number) => s.padEnd(n)
  const padL = (s: string, n: number) => s.padStart(n)
  console.log(`${pad('op', 32)} ${impls.map((i) => padL(i, 15)).join('')}`)
  console.log('─'.repeat(32 + 15 * impls.length + 1))
  for (const r of rows) {
    const p = r.cells[ref]
    // Each rival cell: its median and its ratio to Pyreon (>1 ⇒ Pyreon faster),
    // marked 🤝 when its CI95 overlaps Pyreon's.
    const cell = (name: I) => {
      const c = r.cells[name]
      if (name === ref) return padL(c.med.toFixed(0), 15)
      const ratio = c.med / p.med
      return padL(`${c.med.toFixed(0)} ${overlaps(p.ci, c.ci) ? '🤝' : ''}${ratio.toFixed(2)}x`, 15)
    }
    console.log(`${pad(r.op, 32)} ${impls.map(cell).join('')}`)
    if (r.note) console.log(`  └ ${r.note}`)
  }

  // Summary: the rows with a subscriber first (see ROW ORDER in the header), each
  // against the fastest rival, with the verdict the CIs allow.
  console.log(
    '\nsummary — realistic rows first (a UI store always has a subscriber); diagnostics after',
  )
  for (const r of rows) {
    const p = r.cells[ref]
    let best = impls[1] as I
    for (const impl of impls) {
      if (impl !== ref && r.cells[impl].med < r.cells[best].med) best = impl
    }
    const b = r.cells[best]
    const verdict =
      processes < 3
        ? 'no verdict (<3 processes)'
        : overlaps(p.ci, b.ci)
          ? 'tie'
          : b.med > p.med
            ? 'win'
            : 'loss'
    const tag = r.op.includes('no subscriber') ? ' (diagnostic)' : ''
    console.log(
      `  ${(r.op + tag).padEnd(46)} Pyreon ${p.med.toFixed(1)} vs ${best} ${b.med.toFixed(1)} ns · ratio ${(b.med / p.med).toFixed(2)}× · ${verdict}`,
    )
  }
  console.log(
    `\n(ratio = competitor ÷ Pyreon; >1 ⇒ Pyreon faster; 🤝 = CI95 overlap with Pyreon (a tie). ${windows} small windows × ${processes} fresh processes per (op × impl), library order rotated; cluster-bootstrap CI95 over processes${processes < 3 ? '; <3 processes: the CI cannot carry process variance' : ''}. One run is first-pass. ns machine-dependent — the ratio is the portable signal. sink ${sink})`,
  )
}
