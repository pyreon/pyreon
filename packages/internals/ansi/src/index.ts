/**
 * `@pyreon/ansi` — the one terminal look for every Pyreon command.
 *
 * - `palette.ts`: `CLI_PALETTE` (seven roles, truecolor dark + light, the
 *   nearest xterm-256 index for each, and a 16-colour fallback), the
 *   `EMBER` brand ramp, `SYMBOLS` with ASCII fallbacks, and the six layout
 *   `RULES`.
 * - `detect.ts`: colour level (0 plain / 1 sixteen / 2 256 / 3 truecolor),
 *   terminal theme (`PYREON_CLI_THEME`, `COLORFGBG`), Unicode support
 *   (locale) and layout width (window columns, capped at 100).
 * - `gha.ts`: GitHub Actions annotations for `--gha`.
 * - `missing-paths.ts`: the error for a given path that does not exist.
 * - `missing-package.ts`: whether an import failed because the package is not
 *   installed. Its own entry, `@pyreon/ansi/missing-package`: code that runs
 *   in a browser asks this too, and this index reads `process`.
 * - `note-lines.ts`: a note in a report, and the one about skipped code.
 * - `exit.ts`: `exitAfterFlush(code)`, the only way a command that printed
 *   may exit (a bare `process.exit` truncates piped output).
 * - `output.ts`: `writeOut(text)`, how a command prints a large or structured
 *   report (never `console.log`, which Bun truncates on a full pipe).
 * - `interrupt.ts`: the Ctrl-C verdict line and exit code 130.
 * - `term.ts`: `createTerm()` binds those to one terminal; `term` is the
 *   process's stdout.
 * - `layout.ts`: header, verdict, counts, aligned columns, finding block,
 *   score bar, code frame, word wrap.
 *
 * Private and bundled: every consumer lists it as a devDependency and its
 * build inlines it, so no published package depends on it at install time.
 * No runtime dependency (no chalk / kleur).
 */

export type { ColorLevel, Env, ThemeName } from './detect.ts'
export {
  DEFAULT_WIDTH,
  detectColorLevel,
  detectTheme,
  detectUnicode,
  detectWidth,
  MIN_WIDTH,
  NARROW_WIDTH,
} from './detect.ts'
export type { GhaAnnotation, GhaLevel } from './gha.ts'
export { ghaAnnotation, ghaEscape, ghaLevel, ghaProperty } from './gha.ts'
export { missingAnnotations, reportMissing } from './missing-paths.ts'
export { nameSkipped, noteLines, reportSkipped, skippedLines, skippedNote } from './note-lines.ts'
export { exitAfterFlush } from './exit.ts'
export type { OutputStream } from './output.ts'
export { isClosed, outputError, writeOut } from './output.ts'
export type { InterruptOptions } from './interrupt.ts'
export { onInterrupt } from './interrupt.ts'
export type { Role, RoleColor, SymbolName } from './palette.ts'
export { BACKGROUND, CLI_PALETTE, EMBER, hexToRgb, RULES, SYMBOLS, xterm256Rgb } from './palette.ts'
export type { Paint, Term, TermOptions } from './term.ts'
export {
  createTerm,
  fileUrl,
  padEndVisible,
  padStartVisible,
  stripAnsi,
  term,
  visibleWidth,
} from './term.ts'
export type {
  Align,
  ColumnsOptions,
  Counts,
  FindingInput,
  FindingOptions,
  FrameInput,
  Location,
  Severity,
  SeverityStyle,
  VerdictStatus,
} from './layout.ts'
export {
  bar,
  columns,
  finding,
  formatCounts,
  formatElapsed,
  formatLocation,
  frame,
  header,
  interrupted,
  meta,
  nothingTo,
  plural,
  severityMark,
  severityStyle,
  verdict,
  wrap,
  WRAP_WIDTH,
} from './layout.ts'
