import { Suspense, lazy as onDemand } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

const Side = onDemand(() => import('../../parts/Side'))

export function layout() {
  return (
    <div>
      <RouterView />
      <Suspense fallback={<p>…</p>}>
        <Side />
      </Suspense>
    </div>
  )
}
