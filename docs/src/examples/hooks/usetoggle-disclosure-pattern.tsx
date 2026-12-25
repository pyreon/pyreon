import { useToggle } from '@pyreon/hooks'

/**
 * `useToggle` gives you the value and the functions that change it.
 * The button tells assistive technology with `aria-expanded` whether the panel is open.
 */
export default function UseToggleDisclosurePattern() {
  const { value: open, toggle, setFalse: close } = useToggle()

  return (
    <div class="col">
      <div>
        <button aria-expanded={open()} aria-controls="docs-details" onClick={toggle}>
          {open() ? 'Hide details' : 'Show details'}
        </button>
      </div>
      <div id="docs-details" class="card row" hidden={!open()}>
        <span>The panel stays in the page and is only hidden, so it keeps its state.</span>
        <button onClick={close}>Close</button>
      </div>
    </div>
  )
}
