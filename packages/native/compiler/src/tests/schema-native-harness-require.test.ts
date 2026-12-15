// The schema matrix's Kotlin typed path skips when the real-kotlinx toolchain is missing. In CI's native-validate job
// (`PYREON_REQUIRE_NATIVE_VALIDATE=1`, which downloads the pinned jars first) a missing toolchain must FAIL instead:
// a `skipIf` that quietly skips there is a gate that never runs. The home directory is pointed at an empty one, so
// neither the downloaded jars nor a Gradle cache can be found, whatever this machine has installed.

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof import('node:os')>()
  return { ...os, homedir: () => '/nonexistent-pyreon-home-for-this-test' }
})

const saved = {
  require: process.env.PYREON_REQUIRE_NATIVE_VALIDATE,
  classpath: process.env.PYREON_KOTLINX_SERIALIZATION_CLASSPATH,
}

afterEach(() => {
  for (const [key, value] of [
    ['PYREON_REQUIRE_NATIVE_VALIDATE', saved.require],
    ['PYREON_KOTLINX_SERIALIZATION_CLASSPATH', saved.classpath],
  ] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe('canRunKotlinTypedSchema without the real-kotlinx toolchain', () => {
  it('throws under PYREON_REQUIRE_NATIVE_VALIDATE=1', async () => {
    process.env.PYREON_REQUIRE_NATIVE_VALIDATE = '1'
    delete process.env.PYREON_KOTLINX_SERIALIZATION_CLASSPATH
    const { canRunKotlinTypedSchema } = await import('./schema-native-harness')
    expect(() => canRunKotlinTypedSchema()).toThrow('[Pyreon] PYREON_REQUIRE_NATIVE_VALIDATE=1')
  })

  it('skips (false) without it', async () => {
    delete process.env.PYREON_REQUIRE_NATIVE_VALIDATE
    delete process.env.PYREON_KOTLINX_SERIALIZATION_CLASSPATH
    const { canRunKotlinTypedSchema } = await import('./schema-native-harness')
    expect(canRunKotlinTypedSchema()).toBe(false)
  })
})
