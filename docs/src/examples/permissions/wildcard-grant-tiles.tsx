import { createPermissions } from '@pyreon/permissions'

const keys = ['posts.read', 'posts.write', 'posts.comment.create', 'users.read']

/**
 * One grant for `posts.**` covers every key under `posts`, at any depth.
 * `users.read` stays off: it is in another namespace.
 */
export default function WildcardGrantTiles() {
  const can = createPermissions()

  return (
    <div class="col">
      <div class="row">
        <button onClick={() => can.set({ 'posts.**': true })}>Grant posts.**</button>
        <button onClick={() => can.clear()}>Clear all</button>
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
