import { Suspense, lazy } from '@pyreon/core'
import { Hint, Panel } from '../../islands'
import { Frame } from '../../parts/Frame'
import '../../styles/article.css'

export const hydrate = 'islands'

const Quote = lazy(() => import('../../parts/Quote'))

async function LatePanel() {
  await new Promise((done) => setTimeout(done, 20))

  return <Panel />
}

async function LateHint() {
  await new Promise((done) => setTimeout(done, 20))

  return <Hint />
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
      <Frame>
        <Suspense fallback={<p>…</p>}>
          <LateHint />
        </Suspense>
      </Frame>
    </main>
  )
}
