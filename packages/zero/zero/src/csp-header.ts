/**
 * A CSP as data and as header text, without the middleware: the request
 * pipeline builds the default policy from it (`security-headers.ts`) and must
 * not load `@pyreon/server` for that.
 */

export interface CspDirectives {
  defaultSrc?: string[]
  scriptSrc?: string[]
  styleSrc?: string[]
  imgSrc?: string[]
  fontSrc?: string[]
  connectSrc?: string[]
  mediaSrc?: string[]
  objectSrc?: string[]
  frameSrc?: string[]
  childSrc?: string[]
  workerSrc?: string[]
  frameAncestors?: string[]
  formAction?: string[]
  baseUri?: string[]
  manifestSrc?: string[]
  /** Reporting endpoint URL. */
  reportUri?: string
  /** Reporting endpoint name (CSP Level 3). */
  reportTo?: string
  /** Upgrade insecure requests. */
  upgradeInsecureRequests?: boolean
  /** Block all mixed content. */
  blockAllMixedContent?: boolean
}

const DIRECTIVE_MAP: Record<string, string> = {
  defaultSrc: 'default-src',
  scriptSrc: 'script-src',
  styleSrc: 'style-src',
  imgSrc: 'img-src',
  fontSrc: 'font-src',
  connectSrc: 'connect-src',
  mediaSrc: 'media-src',
  objectSrc: 'object-src',
  frameSrc: 'frame-src',
  childSrc: 'child-src',
  workerSrc: 'worker-src',
  frameAncestors: 'frame-ancestors',
  formAction: 'form-action',
  baseUri: 'base-uri',
  manifestSrc: 'manifest-src',
  reportUri: 'report-uri',
  reportTo: 'report-to',
}

const FLAGS = ['upgradeInsecureRequests', 'blockAllMixedContent']

/**
 * Throws for a name that is no directive, such as `'script-src'` for
 * `scriptSrc`. `where` names the object in the message.
 */
export function assertCspDirective(name: string, where: string): void {
  const known = (key: string): boolean => Object.hasOwn(DIRECTIVE_MAP, key) || FLAGS.includes(key)
  if (known(name)) return
  const camel = name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
  throw new Error(
    `[Pyreon] ${where} does not know ${JSON.stringify(name)}.` +
      (known(camel) ? ` Write \`${camel}\`.` : ' Its names are camelCase, as in `scriptSrc`.'),
  )
}

/**
 * Build a CSP header string from directives — the value `cspMiddleware`
 * sets, for a hand-written server or a static host's header config. Throws for
 * a directive name it does not know.
 */
export function buildCspHeader(directives: CspDirectives, nonce?: string): string {
  const parts: string[] = []
  for (const name of Object.keys(directives)) assertCspDirective(name, 'The `directives` of a CSP')

  for (const [key, cssProp] of Object.entries(DIRECTIVE_MAP)) {
    const value = (directives as Record<string, unknown>)[key]
    if (!value) continue

    if (Array.isArray(value)) {
      // Replace "'nonce'" placeholder with actual nonce
      const resolved = nonce
        ? value.map((v: string) => (v === "'nonce'" ? `'nonce-${nonce}'` : v))
        : value.filter((v: string) => v !== "'nonce'")
      parts.push(`${cssProp} ${resolved.join(' ')}`)
    } else if (typeof value === 'string') {
      parts.push(`${cssProp} ${value}`)
    }
  }

  if (directives.upgradeInsecureRequests) {
    parts.push('upgrade-insecure-requests')
  }
  if (directives.blockAllMixedContent) {
    parts.push('block-all-mixed-content')
  }

  return parts.join('; ')
}
