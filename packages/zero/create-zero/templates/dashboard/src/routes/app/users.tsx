import { For } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { useLoaderData } from '@pyreon/router'

import { formatDate } from '../../lib/format'
import type { User } from '../../lib/models'

export const meta = { title: 'Users' }

export default function Users() {
  useHead({ title: meta.title })

  // Loaded on the server by `users.server.ts`.
  const data = useLoaderData<{ users: User[] }>()

  return (
    <>
      <div class="app-page-header">
        <h1>Users</h1>
        <button class="btn btn-primary">Invite user</button>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          <For
            each={() => data().users}
            by={(u) => u.id}
          >
            {(u) => (
              <tr>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>
                  <span class="pill">{u.role}</span>
                </td>
                <td>{formatDate(u.createdAt)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </>
  )
}
