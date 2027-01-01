import { redirect } from '@pyreon/router'

/** `/app` has a layout and no page of its own: go on to the overview. */
export function loader(): never {
  redirect('/app/dashboard')
}

export default function AppIndex() {
  return null
}
