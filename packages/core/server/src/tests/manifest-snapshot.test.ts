import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — server snapshot', () => {
  it('renders a llms.txt bullet starting with the package prefix', () => {
    const line = renderLlmsTxtLine(manifest)
    expect(line.startsWith('- [@pyreon/server](https://pyreon.dev/docs/reference/server):')).toBe(true)
  })

  it('renders a llms-full.txt section with the right header', () => {
    const section = renderLlmsFullSection(manifest)
    expect(section.startsWith('## @pyreon/server —')).toBe(true)
    expect(section).toContain('```typescript')
  })

  it('renders MCP api-reference entries for every api[] item', () => {
    const record = renderApiReferenceEntries(manifest)
    expect(Object.keys(record).sort()).toEqual([
      'server/activateServerIslands',
      'server/createHandler',
      'server/currentRequest',
      'server/holdUntilBodyEnds',
      'server/hydrateIslands',
      'server/hydrateIslandsAuto',
      'server/island',
      'server/islandsOnlyPages',
      'server/oncePerRequest',
      'server/prerender',
      'server/remoteAddress',
      'server/renderPage',
      'server/serverIsland',
      'server/storedPages',
      'server/useIslandLocals',
      'server/useRequestLocals',
      'server/wrapServer',
    ])
  })
})
