import { Show } from '@pyreon/core'
import { createPermissions } from '@pyreon/permissions'
import { signal } from '@pyreon/reactivity'

type Post = { title: string; author: string }

const posts: Post[] = [
  { title: 'Signals in five minutes', author: 'Ada' },
  { title: 'Forms without tears', author: 'Grace' },
]

/**
 * Change the user: Edit moves to their own post, because the rule gets the post.
 * The checkbox changes one permission with `can.patch`, and Delete appears at once.
 */
export default function PermissionsReactiveCan() {
  const user = signal('Ada')
  const can = createPermissions({
    'posts.update': (post: Post) => post.author === user(),
    'posts.delete': false,
  })

  return (
    <div class="col">
      <div class="row">
        <label class="row">
          Signed in as
          <select value={user()} onChange={(e) => user.set(e.currentTarget.value)}>
            <option value="Ada">Ada</option>
            <option value="Grace">Grace</option>
          </select>
        </label>
        <label class="row">
          <input
            type="checkbox"
            onChange={(e) => can.patch({ 'posts.delete': e.currentTarget.checked })}
          />
          May delete posts
        </label>
      </div>
      {posts.map((post) => (
        <div class="card row">
          <span style={{ flex: '1' }}>
            {post.title} <span class="muted">by {post.author}</span>
          </span>
          <Show when={() => can('posts.update', post)}>
            <button>Edit</button>
          </Show>
          <Show when={() => can('posts.delete')}>
            <button>Delete</button>
          </Show>
        </div>
      ))}
    </div>
  )
}
