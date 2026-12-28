import * as path from 'node:path'

/**
 * `zero({ base })` as the prefix `__pyreonStaticPath` removes: `/app` for
 * `/app/` or `app`, `''` at the domain root.
 */
export function staticBasePrefix(base: string | undefined): string {
  if (!base) return ''
  let end = base.length
  while (end > 0 && base.charCodeAt(end - 1) === 47) end--
  const prefix = base.slice(0, end)

  return prefix === '' || prefix.startsWith('/') ? prefix : `/${prefix}`
}

/**
 * The one resolver that turns a request path into a client file, emitted into
 * every standalone runner (node, bun, deno).
 *
 * ## The contract
 *
 * 1. The path is percent-decoded exactly ONCE, in `__pyreonStaticPath`.
 *    Everything after it works with the decoded string: nothing decodes again,
 *    and nothing turns it back into a `URL` (a file `URL` decodes a second
 *    time when the platform converts it to a path).
 * 2. The decoded path becomes a file path ONCE, in `__pyreonClientFiles`,
 *    which asks the filesystem for the real path (symlinks followed).
 * 3. The hidden-file rule and the containment check run on that REAL path,
 *    and the caller reads exactly the path it gets back: that same file.
 *
 * So a runner never sends a file that lies outside its client folder, nor a
 * hidden one (`/.vite/manifest.json`, `/.env`), whichever way the request
 * spells it or a symlink reaches it. `/.well-known/` at the top is public.
 * What a build writes for itself or for a hosting platform is hidden too: the
 * client build shares its folder with those records (`_headers`,
 * `_pyreon-revalidate.json`), so staging copies them. They are listed by name:
 * `build.assetsDir` may start with an underscore.
 *
 * Every path that names no file goes to the SSR handler, which answers 404 for
 * an unknown route: one that resolves to nothing, one with a slash at the end
 * (a folder), and one with a malformed escape (`/caf%E9`, a link from an old
 * site that the app may redirect).
 *
 * A symlink INSIDE the client folder that points to another public client file
 * works, and so does a client folder that is itself reached through a symlink
 * (a `current` release link). There, Deno's `--allow-read=<folder>` covers the
 * folder as it was given and not its real location, so the resolver then gives
 * the checked path below the given folder: the same file, without any link
 * after the folder itself.
 *
 * The emitted source needs `join` and `sep` from `node:path` in scope; the
 * runner passes its platform's `realPath`, so the same text runs in all three.
 */
export const STATIC_PATH_RUNTIME: string = `// The request path as a client path: \`base\` removed, decoded ONCE. \`null\` when
// it can name no public client file, a malformed escape included.
function __pyreonStaticPath(pathname, base) {
  let raw = pathname
  if (base) {
    if (raw === base) raw = "/"
    else if (raw.startsWith(base + "/")) raw = raw.slice(base.length)
    else return null
  }
  let path
  try {
    path = decodeURIComponent(raw)
  } catch {
    return null
  }
  // A backslash separates folders on Windows, and no file name holds a NUL.
  if (path.includes("\\\\") || path.includes("\\0")) return null
  return __pyreonIsHidden(path.split("/").slice(1)) ? null : path
}

// Top-level names of a build's own records and of a platform's configuration,
// and their precompressed siblings.
const __PYREON_RECORDS = /^_(?:headers|redirects(?:\\.json)?|routes\\.json|worker\\.js|pyreon-.*\\.json)(?:\\.(?:br|gz))?$/i

// One of those, or a segment that starts with "." (\`.env\`, \`.git\`, \`..\`),
// except a leading \`.well-known\`.
function __pyreonIsHidden(segments) {
  return __PYREON_RECORDS.test(segments[0]) || segments.some((s, i) => s.startsWith(".") && !(i === 0 && s === ".well-known"))
}

// The client folder as a set of files: \`file(path)\` takes a path from
// \`__pyreonStaticPath\`, \`beside(file, suffix)\` a file it returned. Both give
// the path to read, links resolved, or \`null\` when there is no such public file.
async function __pyreonClientFiles(clientDir, realPath) {
  let root
  try {
    root = await realPath(clientDir)
  } catch (err) {
    // Every request then belongs to the SSR handler. Say so: the page would
    // load without its scripts and styles.
    console.error("[Pyreon] Static files are not served: cannot read " + clientDir + ". Check that the build output is complete and that the server may read this folder.", err)
    return { file: async () => null, beside: async () => null }
  }
  const prefix = root.endsWith(sep) ? root : root + sep
  // Files are looked up below the real folder, so a release link that moves
  // later changes nothing here, or below the given one where only that may be
  // read (Deno's --allow-read does not follow a link).
  const dir = await realPath(root).then(() => root, () => clientDir)
  const servable = async (candidate) => {
    let real
    try {
      real = await realPath(candidate)
    } catch {
      return null
    }
    if (!real.startsWith(prefix)) return null
    const inside = real.slice(prefix.length)
    return __pyreonIsHidden(inside.split(sep)) ? null : join(dir, inside)
  }
  return {
    // A slash at the end names a folder.
    file: async (path) => (path.endsWith("/") ? null : servable(join(dir, path))),
    beside: (file, suffix) => servable(file + suffix),
  }
}
`

/** The client folder as a set of public files. Both give the real path to read, or `null`. */
export interface ClientFiles {
  file: (path: string) => Promise<string | null>
  beside: (file: string, suffix: string) => Promise<string | null>
}

export interface StaticPathRule {
  staticPath: (pathname: string, base: string) => string | null
  clientFiles: (clientDir: string, realPath: (path: string) => Promise<string>) => Promise<ClientFiles>
}

/** The rule above, to run here instead of in an emitted runner: `zero preview` answers by the same text. */
export function staticPathRule(platform: Pick<typeof path, 'join' | 'sep'> = path): StaticPathRule {
  return new Function(
    'join',
    'sep',
    `${STATIC_PATH_RUNTIME}\nreturn { staticPath: __pyreonStaticPath, clientFiles: __pyreonClientFiles }`,
  )(platform.join, platform.sep) as StaticPathRule
}
