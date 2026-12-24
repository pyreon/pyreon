import { useHead } from '@pyreon/head'
import { Link } from '@pyreon/zero/link'

import { posts } from '../../features/posts'

export default function NewPostPage() {
  useHead({
    title: 'New Post — Pyreon Zero',
    meta: [{ name: 'description', content: 'Create a new post.' }],
  })

  const form = posts.useForm({
    onSuccess: () => {
      window.location.href = '/posts'
    },
  })

  return (
    <div class="post-form">
      <Link
        to="/posts"
        style="color: var(--c-text-muted); font-size: 0.85rem; display: inline-block; margin-bottom: var(--space-lg);"
      >
        ← Back to Posts
      </Link>

      <h1>New Post</h1>
      <p style="color: var(--c-text-muted); margin-bottom: var(--space-xl);">
        This form is powered by <code>@pyreon/feature</code> + <code>@pyreon/form</code> +{' '}
        <code>@pyreon/validation</code> with automatic Zod schema validation.
      </p>

      <form
        method="post"
        onSubmit={(e: Event) => form.handleSubmit(e)}
      >
        <div class="form-field">
          <label {...form.labelProps('title')}>Title</label>
          <input {...form.register('title')} />
          <span
            style="color: var(--c-danger); font-size: 0.85rem;"
            {...form.errorProps('title')}
          >
            {() => {
              // Read both signals every time, so a later error still repaints.
              const error = form.fields.title.error()

              return form.fields.title.touched() ? (error ?? '') : ''
            }}
          </span>
        </div>
        <div class="form-field">
          <label {...form.labelProps('body')}>Body</label>
          <textarea
            rows={6}
            {...form.register('body')}
          />
          <span
            style="color: var(--c-danger); font-size: 0.85rem;"
            {...form.errorProps('body')}
          >
            {() => {
              // Read both signals every time, so a later error still repaints.
              const error = form.fields.body.error()

              return form.fields.body.touched() ? (error ?? '') : ''
            }}
          </span>
        </div>
        <div class="form-field">
          <label class="checkbox-label">
            <input
              type="checkbox"
              {...form.register('published', { type: 'checkbox' })}
            />
            Published
          </label>
        </div>
        <button
          type="submit"
          class="btn"
          disabled={form.pending()}
        >
          {() => (form.pending() ? 'Creating...' : 'Create Post')}
        </button>
      </form>
    </div>
  )
}
