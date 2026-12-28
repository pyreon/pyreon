import { Suspense, lazy } from '@pyreon/core'
import '../styles/footer.css'

const Map = lazy(() => import('../parts/Map'))

export default function Footer() {
  return (
    <footer class="footer">
      <Suspense fallback={<p>…</p>}>
        <Map />
      </Suspense>
    </footer>
  )
}
