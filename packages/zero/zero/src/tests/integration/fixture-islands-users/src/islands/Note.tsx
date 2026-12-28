import { signal } from '@pyreon/reactivity'

export default function Note() {
  const text = signal('')

  return <input aria-label="Note" value={text()} onInput={(e) => text.set(e.currentTarget.value)} />
}
