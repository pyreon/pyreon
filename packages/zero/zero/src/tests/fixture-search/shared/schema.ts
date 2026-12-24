// A schema in a chunk of its own: a route file loads it with `lazySearch`.
export const schema = (raw: Record<string, string>): { page: number } => ({ page: Number(raw.page ?? '1') })
