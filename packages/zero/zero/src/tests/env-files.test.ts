/**
 * `process.env` of server code from Vite's `.env` files: which files, what
 * wins, and what a change does. The built packages in a real app are in the
 * proof of the pull request; the hooks here run through a real Vite.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { envFolder, fillFromEnvFiles, isEnvFile } from '../env-files'

let dir: string
const before = { ...process.env }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'zero-env-'))
})

afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]
  rmSync(dir, { recursive: true, force: true })
})

const file = (name: string, text: string) => writeFileSync(join(dir, name), text)
/** `KEY=value` lines of the files of `dir`, read as under Node. */
const fill = (mode = 'development') => fillFromEnvFiles(mode, dir, false)

describe('fillFromEnvFiles', () => {
  it('reads the files of the mode in the order of Vite, and replaces a ${…} in a value', async () => {
    file('.env', 'ENVT_A=env\nENVT_B=env\nENVT_C=env\nENVT_HOST=db\nENVT_LINK=http://${ENVT_HOST}/x')
    file('.env.local', 'ENVT_B=local\nENVT_C=local')
    file('.env.development', 'ENVT_C=development')
    file('.env.production', 'ENVT_A=production')
    await fill()
    expect(process.env).toMatchObject({
      ENVT_A: 'env',
      ENVT_B: 'local',
      ENVT_C: 'development',
      ENVT_LINK: 'http://db/x',
    })
  })

  it('keeps a value that the process has already, an empty one too', async () => {
    process.env.ENVT_A = 'shell'
    process.env.ENVT_B = ''
    file('.env', 'ENVT_A=file\nENVT_B=file')
    await fill()
    expect(process.env).toMatchObject({ ENVT_A: 'shell', ENVT_B: '' })
  })

  it('called again, applies a changed value and takes a removed one back', async () => {
    process.env.ENVT_SHELL = 'shell'
    file('.env', 'ENVT_A=one\nENVT_GONE=here\nENVT_SHELL=file')
    await fill()
    expect(process.env.ENVT_GONE).toBe('here')
    file('.env', 'ENVT_A=two\nENVT_NEW=new\nENVT_SHELL=file2')
    await fill()
    expect(process.env).toMatchObject({ ENVT_A: 'two', ENVT_NEW: 'new', ENVT_SHELL: 'shell' })
    expect('ENVT_GONE' in process.env).toBe(false)
  })

  it('leaves a value alone that the app has set itself since', async () => {
    file('.env', 'ENVT_A=one')
    await fill()
    process.env.ENVT_A = 'set by the app'
    file('.env', 'ENVT_A=two')
    await fill()
    expect(process.env.ENVT_A).toBe('set by the app')
  })

  it('applies the files of another mode, each app of the process for itself', async () => {
    file('.env.development', 'ENVT_A=development')
    file('.env.production', 'ENVT_B=production')
    mkdirSync(join(dir, 'second'))
    file('second/.env', 'ENVT_SECOND=second')
    await fillFromEnvFiles('development', join(dir, 'second'), false)
    await fill()
    await fill('production')
    expect(process.env.ENVT_A).toBeUndefined()
    expect(process.env).toMatchObject({ ENVT_B: 'production', ENVT_SECOND: 'second' })
  })

  it('leaves NODE_ENV alone', async () => {
    const own = process.env.NODE_ENV
    file('.env', `NODE_ENV=${own}`)
    await fillFromEnvFiles('development', dir, true)
    file('.env', 'NODE_ENV=production')
    await fill()
    expect(process.env.NODE_ENV).toBe(own)
  })

  it('reads nothing for an app without env files', async () => {
    file('.env', 'ENVT_A=one')
    await fillFromEnvFiles('development', false)
    expect(process.env.ENVT_A).toBeUndefined()
  })
})

describe('fillFromEnvFiles in Bun, which has read the files itself', () => {
  const inBun = (mode = 'development') => fillFromEnvFiles(mode, dir, true)

  it('uses the order of Vite, and takes a removed value back', async () => {
    file('.env', 'ENVT_A=env\nENVT_GONE=here\nENVT_HOST=db\nENVT_LINK=http://${ENVT_HOST}/x')
    file('.env.local', 'ENVT_A=local')
    file('.env.development', 'ENVT_A=development')
    // As Bun leaves it: `.env.local` over `.env.development`.
    Object.assign(process.env, {
      ENVT_A: 'local',
      ENVT_GONE: 'here',
      ENVT_HOST: 'db',
      ENVT_LINK: 'http://db/x',
    })
    await inBun()
    expect(process.env).toMatchObject({ ENVT_A: 'development', ENVT_LINK: 'http://db/x' })
    file('.env', 'ENVT_HOST=db2\nENVT_LINK=http://${ENVT_HOST}/x')
    await inBun()
    expect(process.env).toMatchObject({ ENVT_A: 'development', ENVT_LINK: 'http://db2/x' })
    expect('ENVT_GONE' in process.env).toBe(false)
  })

  it('keeps a value of the shell, which is in none of the files', async () => {
    file('.env', 'ENVT_A=file')
    process.env.ENVT_A = 'shell'
    await inBun()
    expect(process.env.ENVT_A).toBe('shell')
  })

  it('has nothing of `.env.development` in a build', async () => {
    file('.env.development', 'ENVT_A=development\nENVT_B=development')
    file('.env.production', 'ENVT_A=production')
    Object.assign(process.env, { ENVT_A: 'development', ENVT_B: 'development' })
    await inBun('production')
    expect(process.env.ENVT_A).toBe('production')
    expect('ENVT_B' in process.env).toBe(false)
  })
})

describe('the folder of the files', () => {
  it('is the root, the `envDir` from it, or none', () => {
    expect(envFolder({}, '/app')).toBe('/app')
    expect(envFolder({ envDir: '../env' }, '/app')).toBe('/env')
    expect(envFolder({ envDir: false }, '/app')).toBe(false)
    expect(envFolder({ envFile: false }, '/app')).toBe(false)
  })

  it('knows its files', () => {
    expect(isEnvFile('/app/.env.local', '/app')).toBe(true)
    expect(isEnvFile('/app/src/.env', '/app')).toBe(false)
    expect(isEnvFile('/app/env.ts', '/app')).toBe(false)
    expect(isEnvFile('/app/.env', false)).toBe(false)
  })
})
