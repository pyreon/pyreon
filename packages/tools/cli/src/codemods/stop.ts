/** `pyreon upgrade` cannot do its work here, so it ends before it writes anything: no source, and no version. */
export class UpgradeStopped extends Error {
  /** `command`: what to run after the fix, on a line of its own so that it can be copied. */
  constructor(message: string, readonly command?: string) {
    super(message)
  }
}
