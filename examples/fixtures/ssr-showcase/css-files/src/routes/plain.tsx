import '../page.css'
import { themeOf } from '../page'

/** No rule of the styler and no script: a stylesheet is all that this page has. */
export const hydrate = 'islands'

export default function Plain() {
  return (
    <p class="note" data-testid="note">
      {Object.keys(themeOf('red')).length} parts
    </p>
  )
}
