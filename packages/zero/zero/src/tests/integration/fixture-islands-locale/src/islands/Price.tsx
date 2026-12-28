import { useLocaleSource } from '@pyreon/core'

/** Reads the locale the way `@pyreon/format` does: from the source, else the runtime's own. */
export default function Price() {
  const source = useLocaleSource()
  return (
    <p data-testid="price">
      {source?.locale?.() ?? 'none'}|{new Intl.NumberFormat(source?.locale?.()).format(1234.5)}
    </p>
  )
}
