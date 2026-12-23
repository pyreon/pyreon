import { createPermissions } from '@pyreon/permissions'
import { signal } from '@pyreon/reactivity'

const roles = {
  viewer: { 'posts.read': true },
  editor: { 'posts.read': true, 'posts.write': true },
  admin: { 'posts.read': true, 'posts.write': true, 'posts.delete': true, 'users.manage': true },
}
type Role = keyof typeof roles

const roleNames: Role[] = ['viewer', 'editor', 'admin']
const keys = ['posts.read', 'posts.write', 'posts.delete', 'users.manage']

/**
 * Choose a role. `can.set()` replaces all permissions with those of the role,
 * and every tile that reads `can(key)` follows.
 */
export default function RbacRoleTiles() {
  const role = signal<Role>('viewer')
  const can = createPermissions(roles.viewer)

  const choose = (next: Role) => {
    role.set(next)
    can.set(roles[next])
  }

  return (
    <div class="col">
      <div class="row">
        {roleNames.map((name) => (
          <button
            aria-pressed={role() === name}
            onClick={() => choose(name)}
            style={{ borderColor: role() === name ? 'var(--accent)' : 'var(--border)' }}
          >
            {name}
          </button>
        ))}
        <span class="muted">Role: {role()}</span>
      </div>
      <div class="row">
        {keys.map((key) => (
          <div
            class="card"
            style={{
              borderColor: can(key) ? 'var(--accent)' : 'var(--border)',
              opacity: can(key) ? '1' : '0.6',
              transition: 'opacity 0.2s',
            }}
          >
            {key}: {can(key) ? 'yes' : 'no'}
          </div>
        ))}
      </div>
    </div>
  )
}
