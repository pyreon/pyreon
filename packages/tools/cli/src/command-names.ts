/**
 * Every `pyreon` command. `dispatch` refuses a name that is not here, and the doc-claims gate reports a page, README or
 * message that names a command that is not here, so the two cannot disagree.
 */
export const COMMANDS: readonly string[] = [
  'add',
  'atlas',
  'check',
  'context',
  'doctor',
  'info',
  'lathe',
  'lint',
  'loom',
  'mcp',
  'new',
  'plain',
  'upgrade',
]

/** The words `pyreon doctor` takes as its first argument; everything else it takes is a flag. */
export const DOCTOR_COMMANDS: readonly string[] = ['diagnose']
