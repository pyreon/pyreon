// A default parameter that reads a module binding a local shadows.
import { defineSearch } from '@pyreon/router'

const fallback = 'x'

export const search = defineSearch((q, d = fallback) => {
  const local = 'y'

  return { v: q.v ?? d, f: local }
})

export default function E2() {
  return null
}
