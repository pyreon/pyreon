export const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page ?? '1'), from: 'params' })
