import { elementRef, onUnmount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'

function Counter() {
  const count = signal(0)

  return <button onClick={() => count.update((n) => n + 1)}>Clicked {count()} times</button>
}

/**
 * Mount puts a component into the box, and the count inside it stays up to date.
 * `mount` returns a function that takes it out again: the next one starts at 0.
 */
export default function MountReactiveChildren() {
  const box = elementRef<HTMLDivElement>()
  const mounted = signal(false)
  let unmount = () => {}

  const show = () => {
    const element = box()
    if (!element) return
    unmount = mount(<Counter />, element)
    mounted.set(true)
  }
  const hide = () => {
    unmount()
    mounted.set(false)
  }
  onUnmount(() => unmount())

  return (
    <div class="col">
      <div class="row">
        <button disabled={mounted()} onClick={show}>
          Mount
        </button>
        <button disabled={!mounted()} onClick={hide}>
          Unmount
        </button>
      </div>
      <div ref={box} class="card" style={{ minHeight: '60px' }} />
    </div>
  )
}
