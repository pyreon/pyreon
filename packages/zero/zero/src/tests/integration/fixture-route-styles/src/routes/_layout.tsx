import { RouterView } from '@pyreon/router'
import '../styles/shell.css'

export function layout() {
  return (
    <div class="shell">
      <RouterView />
    </div>
  )
}
