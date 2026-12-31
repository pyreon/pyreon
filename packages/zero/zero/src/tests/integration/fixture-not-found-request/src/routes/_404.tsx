import { useRoute } from '@pyreon/router'

export default function NotFound() {
  const route = useRoute()

  return <h1>{`not here, from:${route().query.from ?? 'nowhere'}`}</h1>
}
