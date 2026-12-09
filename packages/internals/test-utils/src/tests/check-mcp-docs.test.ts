import { check, compareRegistrations, orphanSections, parseRegisteredTools, parseToolSections } from '../../../../../scripts/check-mcp-docs'

describe('check-mcp-docs — server ⇄ manifest', () => {
  it('parses every server.registerTool registration, single-line and wrapped', () => {
    const src = `
      server.registerTool('get_routes', { description: 'x' }, async () => {})
      server.registerTool(
        'get_content_entry',
        { description: 'x', inputSchema: { slug: z.string() } },
        async () => {},
      )
      server.registerTool("validate", { description: 'x' }, async () => {})
      // server.registerTools('not_a_registration')
    `
    expect(parseRegisteredTools(src)).toEqual(['get_routes', 'get_content_entry', 'validate'])
  })

  it('reports a registered tool the manifest does not describe', () => {
    expect(compareRegistrations(['a', 'b', 'c'], ['a', 'b'])).toEqual({
      notInManifest: ['c'],
      notRegistered: [],
    })
  })

  it('reports a manifest tool the server never registers', () => {
    expect(compareRegistrations(['a'], ['a', 'ghost'])).toEqual({
      notInManifest: [],
      notRegistered: ['ghost'],
    })
  })

  it('is clean when the two sets agree regardless of order', () => {
    expect(compareRegistrations(['b', 'a'], ['a', 'b'])).toEqual({ notInManifest: [], notRegistered: [] })
  })
})

describe('check-mcp-docs — docs sections ⇄ tools', () => {
  const page = ['### Claude Code', '### Cursor', '### get_api', 'text', '### validate  ', '#### get_inner', '### What to check in the code', '### `get_pattern` in a consumer project'].join('\n')

  it('reads only the headings shaped like a tool name', () => {
    expect(parseToolSections(page)).toEqual(['get_api', 'validate'])
  })

  it('reports a tool-shaped section that no tool has', () => {
    expect(orphanSections(['get_api', 'validate', 'get_removed'], ['get_api', 'validate'])).toEqual(['get_removed'])
  })

  it('is clean when every tool-shaped section has its tool, whatever the order or case of the tool names', () => {
    expect(orphanSections(['validate', 'get_api'], ['Get_Api', 'validate', 'diagnose'])).toEqual([])
  })

  it('the real docs page describes no tool the server lacks', () => {
    expect(check().orphaned).toEqual([])
  })
})
