import { Show } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'

function PageHead(props: { title: string; description: string }) {
  useHead(() => ({
    title: props.title,
    meta: [{ name: 'description', content: props.description }],
  }))

  return null
}

/**
 * Type a title and look at the tab of your browser: `useHead` changes the title of this page.
 * Reload the page to get the old title back. The card shows how a search engine may present it.
 */
export default function LiveTitleAndMetaPreview() {
  const title = signal('')
  const description = signal('')
  const shownTitle = () => title() || 'Untitled page'

  return (
    <div class="col">
      <label class="col" style={{ gap: '4px' }}>
        Page title
        <input
          placeholder="My shop"
          value={title()}
          onInput={(e) => title.set(e.currentTarget.value)}
        />
      </label>
      <label class="col" style={{ gap: '4px' }}>
        Description
        <input
          placeholder="Tea and coffee from small farms"
          value={description()}
          onInput={(e) => description.set(e.currentTarget.value)}
        />
      </label>
      <div class="card">
        <strong>{shownTitle()}</strong>
        <div class="muted">{description() || 'No description yet.'}</div>
      </div>
      <Show when={() => title() !== '' || description() !== ''}>
        <HeadProvider context={createHeadContext()}>
          <PageHead title={shownTitle()} description={description()} />
        </HeadProvider>
      </Show>
    </div>
  )
}
