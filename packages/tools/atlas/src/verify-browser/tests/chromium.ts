/** Real Chromium for the specs that need it. */

/** The part of Playwright's `chromium` every spec uses; each names the rest itself. */
interface BrowserType {
  launch(): Promise<{ close(): Promise<void> }>
}

/**
 * The Chromium that Playwright has on this machine, the full browser or the
 * headless shell alone. It is started, not looked for: `executablePath()` names
 * the full one only, so a machine with just the shell would skip in silence.
 *
 * `undefined` when there is none, and only then: one that does not start is an
 * error. A job that provisions Chromium says so with `PYREON_REQUIRE_CHROMIUM=1`
 * (see `test:e2e:atlas-verify`), and there every spec fails without it.
 */
export async function provisionedChromium(spec: string): Promise<BrowserType | undefined> {
  const { chromium } = (await import('playwright-core')) as unknown as { chromium: BrowserType }
  try {
    const browser = await chromium.launch()
    await browser.close()

    return chromium
  } catch (error) {
    if (!String(error).includes("Executable doesn't exist")) throw error
  }
  // Not `console`: vitest does not show what a passing file logs.
  process.stderr.write(
    `[atlas] ${spec}: real-Chromium specs SKIPPED, no Chromium is installed (bunx playwright-core install chromium)\n`,
  )

  return undefined
}
