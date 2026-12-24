/** Compiled by the real transform, for `visitor-changes.browser.test.tsx`: a form whose fields have the app's values. */
import type { Signal } from '@pyreon/reactivity'

export interface FormState {
  text: Signal<string>
  area: Signal<string>
  box: Signal<boolean>
  radio: Signal<string>
  one: Signal<string>
}

export function Form({ state }: { state: FormState }) {
  return (
    <form>
      <input name="text" value={state.text()} onInput={(e) => state.text.set(e.currentTarget.value)} />
      <textarea name="area" value={state.area()} onInput={(e) => state.area.set(e.currentTarget.value)} />
      <input name="box" type="checkbox" checked={state.box()} onChange={(e) => state.box.set(e.currentTarget.checked)} />
      <input name="r" value="x" type="radio" checked={state.radio() === 'x'} onChange={() => state.radio.set('x')} />
      <input name="r" value="y" type="radio" checked={state.radio() === 'y'} onChange={() => state.radio.set('y')} />
      <select name="one" value={state.one()} onChange={(e) => state.one.set(e.currentTarget.value)}>
        <option value="a">a</option>
        <option value="b">b</option>
        <option value="c">c</option>
      </select>
    </form>
  )
}

/** One signal for the whole form: a change of one field writes all of them again. */
export function OneSignal({ form }: { form: Signal<{ name: string; country: string }> }) {
  return (
    <form>
      <input name="text" value={form().name} onInput={(e) => form.set({ ...form(), name: e.currentTarget.value })} />
      <select name="one" value={form().country} onChange={(e) => form.set({ ...form(), country: e.currentTarget.value })}>
        <option value="a">a</option>
        <option value="b">b</option>
        <option value="c">c</option>
      </select>
    </form>
  )
}
