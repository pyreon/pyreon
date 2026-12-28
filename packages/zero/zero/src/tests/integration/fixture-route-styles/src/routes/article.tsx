import { Suspense, lazy } from '@pyreon/core'
import { Panel } from '../islands'
import '../styles/article.css'

export const hydrate = 'islands'

const Quote = lazy(() => import('../parts/Quote'))

export default function Article() {
  return (
    <main class="article">
      <Suspense fallback={<p>…</p>}>
        <Quote />
      </Suspense>
      <Panel />
    </main>
  )
}
