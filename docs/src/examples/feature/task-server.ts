/** A small REST server that lives in memory. In your app the `fetcher` is your own API. */
export function createTaskServer() {
  let nextId = 3
  let rows = [
    { id: '1', title: 'Read the docs', done: true },
    { id: '2', title: 'Define a feature', done: false },
  ]

  const handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    const id = /\/api\/tasks\/([^/?]+)/.exec(url)?.[1]
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}

    if (init?.method === 'POST') {
      const created = { id: String(nextId++), title: String(body.title), done: false }
      rows = [...rows, created]
      return Response.json(created, { status: 201 })
    }
    if (init?.method === 'PUT') {
      rows = rows.map((row) => (row.id === id ? { ...row, ...body, id: row.id } : row))
      return Response.json(rows.find((row) => row.id === id))
    }
    if (init?.method === 'DELETE') {
      rows = rows.filter((row) => row.id !== id)
      return new Response(null, { status: 204 })
    }
    return Response.json(rows)
  }

  // The `fetch` type of some setups has a `preconnect` method. This server has nothing to connect to.
  return Object.assign(handle, { preconnect: () => {} })
}
