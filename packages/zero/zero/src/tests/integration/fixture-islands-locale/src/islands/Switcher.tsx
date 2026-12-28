import { switchLocale, useLocale } from '../../../../../i18n-routing'

export default function Switcher() {
  return (
    <button type="button" data-testid="switch" onClick={() => switchLocale('de')}>
      {useLocale()}
    </button>
  )
}
