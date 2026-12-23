// A client or endpoint another app module declares, read where it is imported (#5162). See `importSiblingFacts`.
import type { ModuleScan } from '@pyreon/native-compiler/plugin-api'
import { FACTS_KEY, HTTP_NONLITERAL_BASEURL, type HttpFacts } from './endpoint'
import { crossFileTokenProblem, respelledTokens, type ClientMiddleware } from './middleware'

/**
 * The clients and endpoints this file IMPORTS from the app module that declares them (`.ts` or `.tsx`, through barrels
 * and renames), copied from that module's own scan (#5162). A client and an endpoint are metadata that declares nothing
 * natively, so an imported one is recorded here under its LOCAL name and every reader of a request (`useQuery`,
 * `useFetch`, a mutation, `useStream`) resolves it exactly as it does a same-file one; a `.endpoint()` declared here on an
 * imported client registers too (this runs before {@link collectEndpointDefs}).
 *
 * An imported endpoint brings its client along under the client's declared name, or `name (file)` when this file already
 * has a client by that name. A `bearer` token is an expression of the DECLARING file, lowered where the request is built:
 * it lowers here when each name it reads is the same declaration here (a store the client's file imports, which the
 * compiler carries into this file), and otherwise is named, never dropped. A `response` schema is a binding of the declaring file, so the endpoint
 * carries where it lives (`responseSchema.home`): the compiler reads the schema's number evidence from that module, for
 * this file's decode AND for the file that declares the decode type (`decode-evidence.ts`).
 *
 * A client brought along is keyed by its name, then `name (file)`, then `name (path)`: three `api.tsx` files that each
 * declare `http` are three clients, and none overwrites another's base URL or middleware.
 */
export function importSiblingFacts(scan: ModuleScan, facts: HttpFacts): void {
  const bindings = scan.importedBindings
  if (bindings.length === 0) return
  /** Client key here for `name` declared in `path`, by that client's declaring file. */
  const clientKeys = new Map<string, string>()
  const importClient = (sibling: HttpFacts, name: string, path: string, key: string): void => {
    const id = `${path}\0${name}`
    if (clientKeys.has(id)) return
    clientKeys.set(id, key)
    facts.clients.set(key, sibling.clients.get(name) ?? HTTP_NONLITERAL_BASEURL)
    const scope = sibling.keyScopes.get(name)
    if (scope !== undefined) facts.keyScopes.set(key, scope)
    const timeout = sibling.timeouts.get(name)
    if (timeout !== undefined) facts.timeouts.set(key, timeout)
    const mw = sibling.middleware.get(name)
    if (mw !== undefined) facts.middleware.set(key, crossFileMiddleware(mw, path, scan))
  }
  const freeKey = (name: string, path: string): string => {
    const file = path.split(/[\\/]/).pop() ?? path
    const free = [name, `${name} (${file})`, `${name} (${path})`].find((key) => !facts.clients.has(key))
    if (free !== undefined) return free
    let n = 2
    while (facts.clients.has(`${name} (${path}) #${n}`)) n++

    return `${name} (${path}) #${n}`
  }
  // Clients first: an imported client keeps its LOCAL name, which a `.endpoint()` here and an endpoint's client must see.
  for (const b of bindings) {
    const sibling = b.state<HttpFacts>(FACTS_KEY)
    if (sibling?.clients.has(b.name) === true) importClient(sibling, b.name, b.path, b.local)
  }
  for (const b of bindings) {
    const sibling = b.state<HttpFacts>(FACTS_KEY)
    const def = sibling?.endpoints.get(b.name)
    if (sibling === undefined || def === undefined || facts.endpoints.has(b.local)) continue
    const id = `${b.path}\0${def.clientName}`
    if (!clientKeys.has(id)) importClient(sibling, def.clientName, b.path, freeKey(def.clientName, b.path))
    const { responseSchema, ...rest } = def
    // The schema is a binding of the declaring file (or of the module it imported it from, already in `home`).
    const response = responseSchema === undefined ? undefined : { ...responseSchema, home: responseSchema.home ?? { path: b.path, name: responseSchema.binding } }
    facts.endpoints.set(b.local, { ...rest, clientName: clientKeys.get(id) as string, ...(response === undefined ? {} : { responseSchema: response }) })
  }
}

/**
 * A client's middleware as a file that imports the client sees it: every entry but a `bearer` token is data and lowers the
 * same. A token is an expression of the declaring file, built into each request here: it lowers when every name it reads
 * is the same declaration in this file (a store the client's file imports), and otherwise makes the client's calls here
 * decline, by name (`crossFileTokenProblem`).
 */
function crossFileMiddleware(mw: ClientMiddleware, path: string, scan: ModuleScan): ClientMiddleware {
  const problem = crossFileTokenProblem(mw, path.split(/[\\/]/).pop() ?? path, scan)

  return problem === undefined ? respelledTokens(mw) : { entries: mw.entries, unlowerable: [...mw.unlowerable, problem] }
}
