/**
 * What a package's exports do for an app, where the compiler has to know it to read routes, guards and state: which call
 * creates the router, which ones leave a page, which ones keep what they are given. The package declares it
 * (`CompilerPlugin.exportRoles`); the compiler names no package.
 */
const ROLES = {
  /** Creates the app's router from its config (`createRouter`). */
  router: true,
  /** Returns the router the app has (`useRouter`). */
  'router-handle': true,
  /** Returns a function that opens another page (`useNavigate`). */
  navigate: true,
  /** Leaves the page for another one by throwing (`redirect`). */
  redirect: true,
  /** Ends the page as missing by throwing (`notFound`). */
  'not-found': true,
  /** Hands what it is given back to the app, which reads it by name (`model`). */
  definition: true,
  /** The same, returned by the hook it makes (`defineStore`). */
  'hook-definition': true,
  /** Runs what it is given after the page is there, or when the user acts: nothing in it can leave the page (`onMount`). */
  later: true,
  /** Keeps the functions among its options and runs them later (`useQuery`). A function that gives the options runs now. */
  'later-options': true,
} as const

export type ExportRole = keyof typeof ROLES

/** The error of a malformed `exportRoles`, or `undefined`. */
export function exportRolesError(roles: unknown, modules: unknown): string | undefined {
  const isMap = typeof roles === 'object' && roles !== null && !Array.isArray(roles)
  if (isMap && Array.isArray(modules) && modules.length > 0 && Object.values(roles).every((role) => typeof role === 'string' && Object.hasOwn(ROLES, role))) return undefined

  return `exportRoles must map export names to one of ${Object.keys(ROLES).join(', ')}, and needs nonempty modules.`
}

interface RolePlugin {
  readonly name: string
  readonly modules?: readonly string[] | undefined
  readonly exportRoles?: Readonly<Record<string, ExportRole>> | undefined
}

/** Module → export name → role. Throws when two plugins declare roles for one module: the winner would depend on their order. */
export function createExportRoles(plugins: readonly RolePlugin[]): ReadonlyMap<string, ReadonlyMap<string, ExportRole>> {
  const roles = new Map<string, ReadonlyMap<string, ExportRole>>()
  const owners = new Map<string, string>()
  for (const { name, modules = [], exportRoles } of plugins) {
    if (exportRoles === undefined) continue
    for (const module of modules) {
      const other = owners.get(module)
      if (other !== undefined) throw new Error(`[Pyreon] the export roles of "${module}" are declared by both "${other}" and "${name}". Remove one of the two plugins from this app.`)
      owners.set(module, name)
      roles.set(module, new Map(Object.entries(exportRoles)))
    }
  }

  return roles
}
