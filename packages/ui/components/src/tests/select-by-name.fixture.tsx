/**
 * Selects that are made from the NAME of the tag, compiled as in an app. No
 * `<select>` with a `value` may stand in here: one of them turns the handling of
 * late options on for the whole page, and then these tests are green without it.
 */
import { type ComponentFn, Dynamic, For, h, type VNodeChild } from '@pyreon/core'
import { Element } from '@pyreon/elements'
import { rocketstyle } from '@pyreon/rocketstyle'
import { styled } from '@pyreon/styler'

interface Props {
  value: string
  children: VNodeChild
}

const Styled = styled('select')`color: red;`
const StyledMember = styled.select`color: red;`
/** The type of `Element` has no `value`: it has the attributes that every tag has. */
const Box = Element as unknown as ComponentFn<Props & { tag: 'select' }>
const Rocket = rocketstyle()({ name: 'Rocket', component: Element }).attrs<{ value?: string }>({ tag: 'select' }).theme({ color: 'red' })

export const SELECTS: [string, ComponentFn<Props>][] = [
  ["styled('select')", (props) => <Styled value={props.value}>{props.children}</Styled>],
  ['styled.select', (props) => <StyledMember value={props.value}>{props.children}</StyledMember>],
  ['rocketstyle', (props) => <Rocket value={props.value}>{props.children}</Rocket>],
  ["h('select')", (props) => h('select', { value: () => props.value }, props.children)],
  ['tag="select"', (props) => <Box tag="select" value={props.value}>{props.children}</Box>],
  ['<Dynamic component="select">', (props) => <Dynamic component="select" value={props.value}>{props.children}</Dynamic>],
]

export function Page(props: { select: ComponentFn<Props>; value: () => string; options: () => string[] }): VNodeChild {
  const Select = props.select

  return (
    <form>
      <Select value={props.value()}>
        <For each={props.options()} by={(option) => option}>
          {(option) => <option value={option}>{option}</option>}
        </For>
      </Select>
    </form>
  )
}
