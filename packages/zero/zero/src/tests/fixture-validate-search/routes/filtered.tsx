// `validateSearch` next to a detected export (`loader`), so the route is
// emitted with a `mod.*` import rather than lazy().
export const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1') })
export const loader = async () => ({ rows: [] })

export default function Filtered() {
  return null
}
