import '../page.css'

/** No component of the styler and no script: a stylesheet is all that this page has, beside the global style of the site. */
export const hydrate = 'islands'

export default function Plain() {
  return (
    <p class="note" data-testid="note">
      plain
    </p>
  )
}
