/**
 * Serves the `index.js` of an emitted Vercel Node function over http by the
 * rule of Vercel's launcher (`launcherType: 'Nodejs'`): it unwraps `default`,
 * and only an export with `fetch` gets a web Request and answers with the
 * Response it returns. A plain function gets Node's `(req, res)`, and what it
 * returns is ignored: our functions return a Response, so that is an error here.
 */
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'

/** Resolves to the origin of the server. It runs until the process ends. */
export async function serveVercelFunction(file) {
  let exported = await import(pathToFileURL(file).href)
  for (let depth = 0; depth < 5 && exported.default; depth++) exported = exported.default
  if (typeof exported.fetch !== 'function') {
    throw new Error(`[vercel] ${file} has no export with \`fetch\`: Vercel calls it with Node's (req, res), and nobody gets the Response`)
  }
  const server = createServer(async (req, res) => {
    const body = req.method === 'GET' || req.method === 'HEAD' ? null : Readable.toWeb(req)
    const request = new Request(new URL(req.url, `http://${req.headers.host}`), { method: req.method, headers: req.headers, body, duplex: 'half' })
    const response = await exported.fetch(request)
    res.statusCode = response.status
    for (const [name, value] of response.headers) res.appendHeader(name, value)
    if (response.body) await pipeline(Readable.fromWeb(response.body), res)
    else res.end()
  })
  await new Promise((listening) => server.listen(0, '127.0.0.1', listening))

  return `http://127.0.0.1:${server.address().port}`
}
