import { Suspense, lazy } from '@pyreon/core'
import { Panel } from '../../islands'
import '../../styles/article.css'

export const hydrate = 'islands'

const Quote = lazy(() => import('../../parts/Quote'))

async function LatePanel() {
  await new Promise((done) => setTimeout(done, 20))

  return <Panel />
}

export default function Article() {
  return (
    <main class="article">
      <Suspense fallback={<p>…</p>}>
        <Quote />
      </Suspense>
      <Suspense fallback={<p>…</p>}>
        <LatePanel />
      </Suspense>
    </main>
  )
}
