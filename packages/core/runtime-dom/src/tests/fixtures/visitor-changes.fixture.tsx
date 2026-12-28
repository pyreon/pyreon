/** Compiled by the real transform, for `visitor-changes.browser.test.tsx`: a form whose fields have the app's values. */
import type { Signal } from '@pyreon/reactivity'

export interface FormState {
  text: Signal<string>
  area: Signal<string>
  box: Signal<boolean>
  radio: Signal<string>
  one: Signal<string>
}

export function Form(props: { state: FormState }) {
  return (
    <form>
      <input name="text" value={props.state.text()} onInput={(e) => props.state.text.set(e.currentTarget.value)} />
      <textarea name="area" value={props.state.area()} onInput={(e) => props.state.area.set(e.currentTarget.value)} />
      <input name="box" type="checkbox" checked={props.state.box()} onChange={(e) => props.state.box.set(e.currentTarget.checked)} />
      <input name="r" value="x" type="radio" checked={props.state.radio() === 'x'} onChange={() => props.state.radio.set('x')} />
      <input name="r" value="y" type="radio" checked={props.state.radio() === 'y'} onChange={() => props.state.radio.set('y')} />
      <select name="one" value={props.state.one()} onChange={(e) => props.state.one.set(e.currentTarget.value)}>
        <option value="a">a</option>
        <option value="b">b</option>
        <option value="c">c</option>
      </select>
    </form>
  )
}

/** One signal for the whole form: a change of one field writes all of them again. */
export function OneSignal(props: { form: Signal<{ name: string; country: string }> }) {
  return (
    <form>
      <input name="text" value={props.form().name} onInput={(e) => props.form.set({ ...props.form(), name: e.currentTarget.value })} />
      <select name="one" value={props.form().country} onChange={(e) => props.form.set({ ...props.form(), country: e.currentTarget.value })}>
        <option value="a">a</option>
        <option value="b">b</option>
        <option value="c">c</option>
      </select>
    </form>
  )
}
