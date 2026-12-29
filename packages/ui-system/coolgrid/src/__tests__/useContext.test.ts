import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockUseContext = vi.fn()

vi.mock('@pyreon/core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@pyreon/core')>()
  return {
    ...original,
    useContext: mockUseContext,
  }
})

describe('useGridContext', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: coreContext is ReactiveContext — mock returns () => value
    mockUseContext.mockReturnValue(() => ({ theme: {} }))
  })

  it('returns props merged with theme grid context', async () => {
    mockUseContext.mockReturnValue(() => ({
      theme: {
        grid: {
          columns: 12,
          container: { xs: '100%', md: 720 },
        },
      },
    }))
    const useGridContext = (await import('../useContext')).default
    const result = useGridContext({ gap: 16 })
    expect(result.gap).toBe(16)
    expect(result.columns).toBe(12)
  })

  it('props override theme values', async () => {
    mockUseContext.mockReturnValue(() => ({
      theme: {
        grid: { columns: 12 },
      },
    }))
    const useGridContext = (await import('../useContext')).default
    const result = useGridContext({ columns: 24 })
    expect(result.columns).toBe(24)
  })

  it('falls back to coolgrid namespace in theme', async () => {
    mockUseContext.mockReturnValue(() => ({
      theme: {
        coolgrid: {
          columns: 16,
          container: { xs: '100%' },
        },
      },
    }))
    const useGridContext = (await import('../useContext')).default
    const result = useGridContext({})
    expect(result.columns).toBe(16)
  })

  it('uses 12 columns without a theme or props', async () => {
    mockUseContext.mockReturnValue(() => ({ theme: {} }))
    const useGridContext = (await import('../useContext')).default
    expect(useGridContext({}).columns).toBe(12)
  })

  it('takes a value of the parent where its own is undefined', async () => {
    const useGridContext = (await import('../useContext')).default
    const parent = { gap: 8, padding: 4, columns: 6 }
    expect(useGridContext({ gap: undefined, padding: 2 }, parent)).toMatchObject({ gap: 8, padding: 2, columns: 6 })
  })
})

describe('getThemeColumns', () => {
  it('takes theme.grid first, then theme.coolgrid', async () => {
    const { getThemeColumns } = await import('../useContext')
    expect(getThemeColumns({ grid: { columns: 10 }, coolgrid: { columns: 16 } })).toBe(10)
    expect(getThemeColumns({ coolgrid: { columns: 16 } })).toBe(16)
  })

  // #4314: a theme without grid keys falls back to coolgrid's defaults
  it('is 12 for a theme without grid keys', async () => {
    const { getThemeColumns } = await import('../useContext')
    expect(getThemeColumns({})).toBe(12)
    expect(getThemeColumns(undefined)).toBe(12)
  })
})
