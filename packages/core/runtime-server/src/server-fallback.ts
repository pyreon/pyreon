import { SERVER_FALLBACK_MARKER, SERVER_RENDER_ERROR_MESSAGE } from '@pyreon/core/internal'

/** URI-encoding that also escapes `-`, so a comment can never hold `--`. */
function encodeMarkerPart(s: string): string {
  return encodeURIComponent(s).replace(/-/g, '%2D')
}

/**
 * The server side of an error an error boundary caught: what the boundary's
 * fallback receives (`shown`) and the marker that tells hydration so
 * (`marker`, the data of the comment that opens the boundary's range; the
 * browser reads it with `@pyreon/core`'s `_readServerFallback`). In
 * development both carry the error's name and message, so the browser's
 * fallback renders what the server's did; in production neither carries
 * anything of the error.
 */
export function serverFallback(err: unknown): { shown: unknown; marker: string } {
  if (process.env.NODE_ENV === 'production') {
    return { shown: new Error(SERVER_RENDER_ERROR_MESSAGE), marker: SERVER_FALLBACK_MARKER }
  }
  const detail =
    err instanceof Error
      ? `${encodeMarkerPart(err.name)}:${encodeMarkerPart(err.message)}`
      : `~:${encodeMarkerPart(String(err))}`

  return { shown: err, marker: `${SERVER_FALLBACK_MARKER}:${detail}` }
}
