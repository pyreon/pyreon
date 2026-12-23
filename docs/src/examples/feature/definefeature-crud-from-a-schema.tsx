import { For, Show } from '@pyreon/core'
import { defineFeature } from '@pyreon/feature'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { z } from 'zod'
import { createTaskServer } from './task-server'

const tasks = defineFeature({
  name: 'docs-tasks',
  schema: z.object({
    id: z.string(),
    title: z.string().min(2, 'A title has at least 2 letters.'),
    done: z.boolean(),
  }),
  api: '/api/tasks',
  fetcher: createTaskServer(),
})

function TaskList() {
  const list = tasks.useList()
  const update = tasks.useUpdate()
  const remove = tasks.useDelete()
  const isDone = (id: string) => list.data()?.find((task) => task.id === id)?.done ?? false

  return (
    <Show when={() => list.isSuccess()} fallback={<div class="muted">Loading the tasks…</div>}>
      <For each={list.data() ?? []} by={(task) => task.id}>
        {(task) => (
          <div class="card row">
            <label class="row" style={{ flex: '1' }}>
              <input
                type="checkbox"
                checked={isDone(task.id)}
                onChange={(e) =>
                  update.mutate({ id: task.id, data: { done: e.currentTarget.checked } })
                }
              />
              {task.title}
            </label>
            <button aria-label={`Delete ${task.title}`} onClick={() => remove.mutate(task.id)}>
              Delete
            </button>
          </div>
        )}
      </For>
    </Show>
  )
}

function NewTask() {
  const form = tasks.useForm({ onSuccess: () => form.reset() })

  return (
    <form class="col" noValidate onSubmit={form.handleSubmit}>
      <tasks.Field form={form} name="title" label="New task" class="col" />
      <div class="row">
        <button type="submit" disabled={form.isSubmitting()}>
          Create
        </button>
      </div>
    </form>
  )
}

/**
 * One schema gives you the list, the form with its rules, and the requests behind them.
 * Create, tick or delete a task: the list loads again by itself after each change.
 */
export default function DefineFeatureCrudFromASchema() {
  const client = new QueryClient()

  return (
    <QueryClientProvider client={client}>
      <div class="col">
        <NewTask />
        <TaskList />
      </div>
    </QueryClientProvider>
  )
}
