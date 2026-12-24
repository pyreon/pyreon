import type { Props } from '@pyreon/core'
import { HeadProvider } from '@pyreon/head/provider'
import { Link, RouterView } from '@pyreon/router'
import '../style.css'

export function layout(_props: Props) {
  return (
    <HeadProvider>
      <div id="layout">
        <header>
          <h1>Pyreon Playground</h1>
          <nav>
            <Link to="/">Home</Link>
            <Link to="/showcase">Showcase</Link>
            <Link to="/advanced">Advanced</Link>
            <Link to="/primitives">Primitives</Link>
            <Link to="/about">About</Link>
          </nav>
        </header>
        <main>
          <RouterView />
        </main>
      </div>
    </HeadProvider>
  )
}
