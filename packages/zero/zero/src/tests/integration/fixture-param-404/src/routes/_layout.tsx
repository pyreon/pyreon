import { RouterView } from '@pyreon/router'

export function layout() {
  return (
    <div>
      <header>The site</header>
      <RouterView />
    </div>
  )
}
