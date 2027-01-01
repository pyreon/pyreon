/** A page that asks for its data on the server, for the test in Chromium. `notes-page.test.tsx` keeps `SERVED` what a server sends. */
import { createEffect, createResource, createSignal, For, onMount, Suspense } from '../../index'

export const log: string[] = []

const load = async (): Promise<string[]> => {
  log.push('asks')
  await new Promise((resolve) => setTimeout(resolve, 20))

  return ['milk', 'bread']
}

function Notes() {
  const [notes, { mutate }] = createResource(load)
  const [text, setText] = createSignal('')
  let list: HTMLUListElement | undefined
  onMount(() => log.push(`mounted in the page: ${list?.isConnected}, with ${list?.children.length}`))
  createEffect(() => log.push(`text: ${text()}`))

  const add = (): void => {
    mutate((all) => [text(), ...(all ?? [])])
    setText('')
  }

  return (
    <section>
      <ul ref={list}><For each={notes()}>{(note) => <li>{note}</li>}</For></ul>
      <input aria-label="search" />
      <input aria-label="note" value={text()} onInput={(event) => setText(event.currentTarget.value)} />
      <button type="button" onClick={add}>Add {notes()?.length}</button>
    </section>
  )
}

export const NotesPage = () => <Suspense fallback={<em>loading</em>}><Notes /></Suspense>

export const SERVED =
  '<!--$--><!--$--><!--$pas1--><!--$--><section><ul><!--pyreon-for--><li>milk</li><li>bread</li><!--/pyreon-for:0 1--></ul><input aria-label="search" /><input aria-label="note" value="" /><button type="button">Add <!--$-->2<!--/$--></button></section><!--/$--><!--$pae--><!--/$--><!--/$-->'
