import { For } from '@pyreon/core'
import { createHttp } from '@pyreon/http'
import { mock } from '@pyreon/http/mock'
import { standardSchema } from '@pyreon/http/schema'
import { createResource, signal } from '@pyreon/reactivity'
import { z } from 'zod'

const Task = z.object({ id: z.string(), title: z.string() })
const rows = [
  { id: '1', title: 'Write the docs' },
  { id: '2', title: 'Ship it' },
]
const headers = { 'content-type': 'application/json' }

const api = createHttp({
  baseUrl: '/api',
  schema: standardSchema,
  use: [
    mock([
      { path: '/tasks', headers, body: () => JSON.stringify(rows) },
      {
        method: 'POST',
        path: '/tasks',
        status: 201,
        headers,
        body: (call) => {
          const created = { ...JSON.parse(String(call.body)), id: String(rows.length + 1) }
          rows.push(created)
          return JSON.stringify(created)
        },
      },
    ]),
  ],
})

const listTasks = api.endpoint('GET /tasks', { response: Task.array() })
const createTask = api.endpoint('POST /tasks', { response: Task })

/**
 * Add a task: `createTask` sends it, and `listTasks` gets the new list.
 * Both answers are checked against the `Task` schema. `mock` answers in place of a server.
 */
export default function MockedCrudEndpoints() {
  const title = signal('')
  const tasks = createResource(
    () => undefined,
    () => listTasks(),
  )

  const add = async (e: SubmitEvent) => {
    e.preventDefault()
    if (!title().trim()) return
    await createTask({ json: { title: title().trim() } })
    title.set('')
    tasks.refetch()
  }

  return (
    <div class="col">
      <form class="row" onSubmit={add}>
        <label class="row">
          New task
          <input value={title()} onInput={(e) => title.set(e.currentTarget.value)} />
        </label>
        <button type="submit">Send POST /tasks</button>
      </form>
      <div class="card">
        <For each={tasks.data() ?? []} by={(task) => task.id}>
          {(task) => (
            <div>
              {task.id}. {task.title}
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
