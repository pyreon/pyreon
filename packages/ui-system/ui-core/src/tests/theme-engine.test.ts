import { describe, expect, it, vi } from 'vitest'

/**
 * The theme-engine registration seam breaks the ui-core ↔ unistyle cycle:
 * `@pyreon/unistyle` registers its engine via `setThemeEngine`, `<PyreonUI>`
 * reads it via `getThemeEngine`, and ui-core carries no unistyle dependency.
 */
describe('theme-engine registration seam', () => {
  it('getThemeEngine returns a graceful FALLBACK (not a throw) when no engine is registered', async () => {
    // Fresh module instance (the global one is registered by the test setup's
    // `import "@pyreon/unistyle"`) — this one starts unregistered. Rather than
    // crash `<PyreonUI>`, it degrades to an identity engine (a rocketstyle-only
    // app that never loads unistyle must render, not throw).
    vi.resetModules()
    const te = await import('../theme-engine')
    const engine = te.getThemeEngine()
    // Identity enrich + empty vars + identity cpse.
    const theme = { rootSize: 20 }
    expect(engine.enrichTheme(theme)).toBe(theme)
    expect(engine.themeToCssVars(theme)).toEqual({ vars: {}, css: '' })
    // The whole fallback is the "degrade, never throw" contract, so assert
    // every member of it rather than the two that happen to be easiest. The
    // two below were the uncovered half, and `responsiveStyles` is the one a
    // theme-only rocketstyle chain calls -- with no unistyle in the graph
    // there is no responsive engine to render through, so emitting NOTHING is
    // the correct answer and a bare-rocketstyle app stays exactly as styled.
    // `cpseRewrite` is optional on the interface (it reuses styler's rewrite
    // slot), and takes the css text plus the vars-out record it may write into.
    expect(engine.cpseRewrite?.('a{b:c}', {})).toBe('a{b:c}')
    expect(engine.responsiveStyles({ color: 'red' }, (x: unknown) => x)).toBeUndefined()
  })

  it('warns about the fallback engine ONCE per module instance, not on every read', async () => {
    vi.resetModules()
    const te = await import('../theme-engine')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const first = te.getThemeEngine()
      const second = te.getThemeEngine()
      expect(second).toBe(first)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).toContain('fallback theme engine')
    } finally {
      warn.mockRestore()
    }
  })

  it('setThemeEngine registers an engine that getThemeEngine returns', async () => {
    vi.resetModules()
    const te = await import('../theme-engine')
    const engine = {
      enrichTheme: (t: { rootSize?: number }) => t,
      themeToCssVars: () => ({ vars: {}, css: '' }),
      cpseRewrite: (frag: string) => frag,
    } as unknown as Parameters<typeof te.setThemeEngine>[0]
    te.setThemeEngine(engine)
    expect(te.getThemeEngine()).toBe(engine)
  })

  it('breakpointsOf gives those of the theme, else those of the engine, else none', async () => {
    vi.resetModules()
    const te = await import('../theme-engine')
    const own = { phone: 0, desk: 900 }
    // Nothing registered: a theme of its own counts, and nothing else renders per breakpoint.
    expect(te.breakpointsOf({ breakpoints: own })).toBe(own)
    expect(te.breakpointsOf({})).toEqual({})
    expect(te.breakpointsOf(undefined)).toEqual({})

    const breakpoints = { xs: 0, sm: 576 }
    te.setThemeEngine({ breakpoints } as unknown as Parameters<typeof te.setThemeEngine>[0])
    expect(te.breakpointsOf({ breakpoints: own })).toBe(own)
    expect(te.breakpointsOf({ breakpoints: {} })).toBe(breakpoints)
    expect(te.breakpointsOf({})).toBe(breakpoints)
    expect(te.breakpointsOf(undefined)).toBe(breakpoints)
  })

  it('importing @pyreon/unistyle registers a working engine (the real seam)', async () => {
    vi.resetModules()
    await import('@pyreon/unistyle')
    const te = await import('../theme-engine')
    const eng = te.getThemeEngine()
    // The real enrichTheme adds the __PYREON__ responsive block.
    const enriched = eng.enrichTheme({ breakpoints: { xs: 0, sm: 576 } })
    expect(enriched.__PYREON__).toBeDefined()
  })
})
