import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { GUIDED_TOOLS, renderMcpInstructions } from '@pyreon/ai-guidance'
import { createServer } from '../index'

// An assistant picks a tool from `tools/list` alone. The 24 tools used to be
// registered with no description on the tool or any input, so a client saw
// bare names like `validate(code, filename)` and guessed. This is the lock for
// the class: EVERY tool, and every input of every tool, carries a description.

async function connect(): Promise<{ client: Client; close: () => Promise<void> }> {
  const [ct, st] = InMemoryTransport.createLinkedPair()
  const server = createServer()
  await server.connect(st)
  const client = new Client({ name: 'descriptions', version: '0.0.0' })
  await client.connect(ct)

  return {
    client,
    close: async () => {
      await client.close()
      await server.close()
    },
  }
}

// Every current tool only reads (the project, git, the bundled docs) and
// answers in text. `idempotentHint` is meaningless for read-only tools (MCP
// spec) and left out to save tokens.
const READS = { readOnlyHint: true, openWorldHint: false }

const EXPECTED_ANNOTATIONS: Record<string, unknown> = {
  get_api: READS,
  validate: READS,
  explain_reactivity: READS,
  migrate_react: READS,
  migrate_pyreon: READS,
  diagnose: READS,
  explain_error: READS,
  get_routes: READS,
  get_components: READS,
  get_content_collection: READS,
  get_content_entry: READS,
  get_browser_smoke_status: READS,
  get_atlas_catalog: READS,
  get_atlas_component: READS,
  get_dependency_fabric: READS,
  get_api_client: READS,
  get_api_operation: READS,
  explain_api_diff: READS,
  get_pattern: READS,
  get_anti_patterns: READS,
  get_changelog: READS,
  audit_test_environment: READS,
  audit_islands: READS,
  mcp_overview: READS,
}

describe('MCP tool descriptions', () => {
  it('every tool has a title, a description and its expected annotations', async () => {
    const { client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      expect(tools.length).toBeGreaterThan(20)
      const missing = tools.filter((t) => !t.description || t.description.trim().length < 40).map((t) => t.name)
      expect(missing, 'tools without a real description').toEqual([])
      expect(tools.filter((t) => !t.title).map((t) => t.name), 'tools without a title').toEqual([])
      // Annotations tell a client whether it may run a tool without asking.
      // Per tool, written out: a future tool that writes must not inherit
      // `readOnlyHint: true` by copy-paste, and a tool missing here fails.
      const actual = Object.fromEntries(tools.map((t) => [t.name, t.annotations]))
      expect(actual).toEqual(EXPECTED_ANNOTATIONS)
    } finally {
      await close()
    }
  })

  it('every input field of every tool has a description', async () => {
    const { client, close } = await connect()
    try {
      const { tools } = await client.listTools()
      const undescribed: string[] = []
      for (const t of tools) {
        const props = (t.inputSchema.properties ?? {}) as Record<string, { description?: string }>
        for (const [field, schema] of Object.entries(props)) {
          if (!schema.description || schema.description.trim().length === 0) undescribed.push(`${t.name}.${field}`)
        }
      }
      expect(undescribed).toEqual([])
    } finally {
      await close()
    }
  })

  it('sends instructions that name only tools the server registers', async () => {
    const { client, close } = await connect()
    try {
      const instructions = client.getInstructions()
      expect(instructions).toBe(renderMcpInstructions())
      expect(instructions).toContain('Components run once')

      const registered = new Set((await client.listTools()).tools.map((t) => t.name))
      // The scaffolded AGENTS.md / CLAUDE.md point at these tools by name.
      for (const { name } of GUIDED_TOOLS) expect(registered, name).toContain(name)
      for (const name of ['validate', 'get_api', 'diagnose', 'mcp_overview']) {
        expect(instructions).toContain(name)
        expect(registered, name).toContain(name)
      }
    } finally {
      await close()
    }
  })
})
