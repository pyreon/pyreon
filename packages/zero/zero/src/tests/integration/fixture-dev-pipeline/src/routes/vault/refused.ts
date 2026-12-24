import { notFound } from '@pyreon/router'

export default function Refused() {
  return null
}

/** Refused: the folder's not-found page answers in place of this one. */
export const guard = () => notFound()
