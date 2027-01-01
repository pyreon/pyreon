// useLinking — open an external URL in the platform browser / handler.
//
// A cross-platform imperative hook (no reactive state): call `openUrl` on a
// user tap to hand a URL off to the OS. Mirrors the shape the PMTC native
// compiler recognizes — `const linking = useLinking(); linking.openUrl(url)`
// lowers to `PyreonLinking` on iOS (`UIApplication.shared.open`) and Android
// (`Intent.ACTION_VIEW`), and runs `window.open` on the web.
//
// No permission, no async result — the OS takes over once the URL is handed
// off.

import { isClient } from '@pyreon/reactivity'

/**
 * Schemes `openUrl` hands to the platform without being told to. `openUrl` is
 * exactly the call that receives URLs from content, CMS fields and API
 * responses, so any other scheme is named by the app, per call (`schemes`).
 */
const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto', 'tel', 'sms'])

/**
 * Schemes that no call opens, also when it names them:
 * `window.open('javascript:…')` runs script (in the opener's origin on some
 * engines), `data:` URLs are the classic phishing vehicle, and `file:`,
 * `content:` and `intent:` reach into the device.
 */
const REFUSED_SCHEMES = new Set(['javascript', 'data', 'file', 'content', 'intent'])

function isAllowedUrl(url: string, schemes: readonly string[] | undefined): boolean {
  /* v8 ignore next — only reached from openUrl, which already returned on the
     server; the guard states the SSR contract at the `window` access site. */
  if (!isClient) return false
  try {
    // Resolved against the page so a relative path ('/docs') counts as the
    // page's own http(s) scheme. The URL parser also normalises case and
    // strips the leading whitespace/control chars browsers ignore, which a
    // string prefix check would miss (`'  JaVaScRiPt:…'`).
    const scheme = new URL(url, window.location.href).protocol.slice(0, -1)
    if (REFUSED_SCHEMES.has(scheme)) return false

    return ALLOWED_SCHEMES.has(scheme) || schemes?.some((s) => s.toLowerCase() === scheme) === true
  } catch {
    return false
  }
}

/** What one `openUrl` call allows (the same name as the runtime type on iOS and Android). */
export interface PyreonOpenUrlOptions {
  /**
   * Schemes this call opens besides the default ones, without the colon:
   * `['myapp']` for `myapp://orders/42`. The case does not matter.
   * `javascript`, `data`, `file`, `content` and `intent` stay refused.
   */
  schemes?: readonly string[] | undefined
}

export interface UseLinkingResult {
  /**
   * Open a URL in the platform browser (or the app registered for its scheme).
   * `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs (and relative paths)
   * are opened, and the schemes the call names in `schemes`; anything else is
   * refused with a dev warning.
   */
  openUrl: (url: string, options?: PyreonOpenUrlOptions) => void
}

/**
 * Open external URLs from a Pyreon app.
 *
 * @example
 * ```tsx
 * const linking = useLinking()
 *
 * <button onClick={() => linking.openUrl("https://pyreon.dev")}>Open docs</button>
 *
 * // Another app, through its own scheme:
 * linking.openUrl("myapp://orders/42", { schemes: ["myapp"] })
 * ```
 */
export function useLinking(): UseLinkingResult {
  return {
    openUrl: (url, options) => {
      if (!isClient || typeof window.open !== 'function') return
      if (!isAllowedUrl(url, options?.schemes)) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon] useLinking: refused to open "${url.slice(0, 80)}" — it opens http(s), mailto, tel and sms URLs, and a scheme the call names (\`openUrl(url, { schemes: ['myapp'] })\`), but never javascript, data, file, content or intent.`,
          )
        }
        return
      }
      // `noopener,noreferrer` so the opened page can't reach back through
      // `window.opener` — the standard security posture for external links.
      window.open(url, '_blank', 'noopener,noreferrer')
    },
  }
}
