import { describe, expect, it } from 'vitest'
import { detectAgent, detectPackageManager, nextSteps } from '../package-manager'

// The next-steps note printed `bun install` / `bun run dev` even for `npm create @pyreon/zero`.
describe('next steps use the package manager the scaffolder was invoked with', () => {
  it.each([
    ['npm/10.9.0 node/v22.11.0 darwin arm64 workspaces/false', 'npm'],
    ['pnpm/9.12.0 npm/? node/v22.11.0 darwin arm64', 'pnpm'],
    ['yarn/4.5.1 npm/? node/v22.11.0 darwin arm64', 'yarn'],
    ['bun/1.3.0 npm/? node/v24.3.0 darwin arm64', 'bun'],
  ] as const)('%s -> %s', (agent, pm) => {
    expect(detectPackageManager(agent)).toBe(pm)
  })

  // `npx` ships with every Node install; `bunx` exists only where bun does.
  it('falls back to npm with no agent or an unknown one, unless this process runs on bun', () => {
    const fallback = process.versions.bun !== undefined ? 'bun' : 'npm'
    expect(detectPackageManager(undefined)).toBe(fallback)
    expect(detectPackageManager('')).toBe(fallback)
    expect(detectPackageManager('deno/2.0.0')).toBe(fallback)
  })

  it('keeps the version (yarn 1 needs a different MCP command)', () => {
    expect(detectAgent('yarn/1.22.22 npm/? node/v22.11.0 darwin arm64')).toEqual({ name: 'yarn', version: '1.22.22' })
  })

  it('prints each tool’s own install and dev commands', () => {
    const project: Parameters<typeof nextSteps>[0] = { name: 'my-app', template: 'app', integrations: [] }
    expect(nextSteps(project, 'npm')).toEqual(['cd my-app', 'npm install', 'npm run dev'])
    expect(nextSteps(project, 'pnpm')).toEqual(['cd my-app', 'pnpm install', 'pnpm run dev'])
    expect(nextSteps(project, 'yarn')).toEqual(['cd my-app', 'yarn install', 'yarn run dev'])
    expect(nextSteps(project, 'bun')).toEqual(['cd my-app', 'bun install', 'bun run dev'])
  })

  it('keeps bun for the monorepo template, whose root scripts call `bun run --filter`', () => {
    expect(nextSteps({ name: 'mono', template: 'monorepo', integrations: [] }, 'npm')).toEqual([
      'cd mono',
      'bun install',
      'bun run dev',
    ])
  })

  it('has a step for the keys of an integration, before the app starts', () => {
    expect(nextSteps({ name: 'my-app', template: 'dashboard', integrations: ['supabase'] }, 'npm')).toEqual([
      'cd my-app',
      'npm install',
      'cp .env.example .env.local  (then fill in the keys)',
      'npm run dev',
    ])
    expect(nextSteps({ name: 'mono', template: 'monorepo', integrations: ['email'] }, 'npm')).toContain(
      'cp apps/web/.env.example apps/web/.env.local  (then fill in the keys)',
    )
  })
})
