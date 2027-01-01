import { useParams } from '@pyreon/router'

export default function NotFound() {
  const { lang } = useParams<{ lang: string }>()

  return <h1>Nothing in {lang}</h1>
}
