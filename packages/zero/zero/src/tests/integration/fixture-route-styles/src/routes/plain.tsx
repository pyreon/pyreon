import { Link } from '@pyreon/router'

export default function Plain() {
  return (
    <main>
      No stylesheet of its own. <Link to="/nowhere">Nowhere</Link>
    </main>
  )
}
