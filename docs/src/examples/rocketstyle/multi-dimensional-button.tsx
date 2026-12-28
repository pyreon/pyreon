import { Element } from '@pyreon/elements'
import { signal } from '@pyreon/reactivity'
import rocketstyle from '@pyreon/rocketstyle'

const states = ['primary', 'danger', 'neutral'] as const
const sizes = ['small', 'medium', 'large'] as const
const variants = ['solid', 'outline'] as const

const Button = rocketstyle()({ name: 'Button', component: Element })
  .attrs({ tag: 'button' })
  .theme({ borderWidth: 2, borderStyle: 'solid', borderRadius: 6 })
  .states({
    primary: { backgroundColor: '#1d4ed8', borderColor: '#1d4ed8', color: '#ffffff' },
    danger: { backgroundColor: '#b91c1c', borderColor: '#b91c1c', color: '#ffffff' },
    neutral: { backgroundColor: '#4b5563', borderColor: '#4b5563', color: '#ffffff' },
  })
  .sizes({
    small: { fontSize: 12, paddingX: 8, paddingY: 4 },
    medium: { fontSize: 14, paddingX: 14, paddingY: 8 },
    large: { fontSize: 18, paddingX: 20, paddingY: 12 },
  })
  .variants({
    solid: {},
    outline: { backgroundColor: 'transparent', color: 'var(--text)' },
  })

type ChoiceProps<T extends string> = {
  label: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
}

function Choice<T extends string>(props: ChoiceProps<T>) {
  const choose = (value: string) => {
    const option = props.options.find((entry) => entry === value)
    if (option) props.onChange(option)
  }

  return (
    <label class="row">
      {props.label}
      <select value={props.value} onChange={(e) => choose(e.currentTarget.value)}>
        {props.options.map((option) => (
          <option value={option}>{option}</option>
        ))}
      </select>
    </label>
  )
}

/**
 * Choose a state, a size and a variant. Each one is a prop of `Button` and is described once,
 * and the three together make 18 different buttons.
 */
export default function MultiDimensionalButton() {
  const state = signal<(typeof states)[number]>('primary')
  const size = signal<(typeof sizes)[number]>('medium')
  const variant = signal<(typeof variants)[number]>('solid')

  return (
    <div class="col">
      <div class="row">
        <Choice
          label="State"
          options={states}
          value={state()}
          onChange={(value) => state.set(value)}
        />
        <Choice label="Size" options={sizes} value={size()} onChange={(value) => size.set(value)} />
        <Choice
          label="Variant"
          options={variants}
          value={variant()}
          onChange={(value) => variant.set(value)}
        />
      </div>
      <div style={{ minHeight: '56px' }}>
        <Button state={state()} size={size()} variant={variant()}>
          Submit
        </Button>
      </div>
    </div>
  )
}
