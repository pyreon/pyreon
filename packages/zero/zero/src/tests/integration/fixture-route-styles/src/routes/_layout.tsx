import { Link, RouterView } from '@pyreon/router'
import { Footer } from '../islands'
import '../styles/shell.css'

export function layout() {
  return (
    <div class="shell">
      <nav>
        <Link to="/">Home</Link>
        <Link to="/about">About</Link>
        <Link to="/plain">Plain</Link>
        <Link to="/team">Team</Link>
      </nav>
      <RouterView />
      <Footer />
    </div>
  )
}
