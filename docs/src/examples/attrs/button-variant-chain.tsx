import attrs from '@pyreon/attrs'
import { Element } from '@pyreon/elements'
import { signal } from '@pyreon/reactivity'

const Button = attrs({ name: 'Button', component: Element }).attrs({ tag: 'button' })

const PrimaryButton = Button.attrs({
  style: { background: 'var(--accent)', borderColor: 'var(--accent)', color: 'var(--bg)' },
})

const SaveButton = PrimaryButton.attrs({ label: 'Save' })

/**
 * Each `.attrs()` call makes a new component with more default props: `SaveButton` is a
 * `PrimaryButton` with a label. The last button shows that a prop you write wins over a default.
 */
export default function ButtonVariantChain() {
  const last = signal('none')

  return (
    <div class="col">
      <div class="row">
        <Button label="Cancel" onClick={() => last.set('Button')} />
        <PrimaryButton label="Send" onClick={() => last.set('PrimaryButton')} />
        <SaveButton onClick={() => last.set('SaveButton')} />
        <SaveButton label="Save a copy" onClick={() => last.set('SaveButton with its own label')} />
      </div>
      <div class="muted">Last pressed: {last()}</div>
    </div>
  )
}
