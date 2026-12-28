/** How long a late answer takes: longer than signing out and in again. */
const LATE_MS = 4_000

/** A request of the app's own that nothing aborts, so its answer always arrives. */
export async function late(part: string): Promise<string> {
  const response = await fetch(`/api/me?part=${encodeURIComponent(part)}&ms=${LATE_MS}`)

  return response.text()
}
