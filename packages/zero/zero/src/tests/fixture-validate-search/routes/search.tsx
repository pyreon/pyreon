// Only `validateSearch` (+ the page): the documented typed-search shape.
export const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') })

export default function Search() {
  return null
}
