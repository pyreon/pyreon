import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { canRunKotlin, kotlinToolchain } from './differential-harness'
import { resolveJava } from '../../../runtime-kotlin/scripts/java-runtime'

/** The `java` that runs jars here (never a bare `java` — see `resolveJava`). */
const JAVA = resolveJava() ?? 'java'

/**
 * EXECUTE the Kotlin decode of an integer past 2^31.
 *
 * TS `number` has no int/float split and Swift's `Int` is 64-bit, so a source
 * `{ createdAt: number }` holds an epoch-milliseconds value (1.7e12) on iOS.
 * The emit used to lower it to Kotlin's 32-bit `Int`, so the SAME payload threw
 * `Failed to parse int` on Android only. Every typecheck-level gate accepted
 * that (an `Int` field is perfectly valid Kotlin) — the bug is only visible
 * when the emitted data class actually decodes a value, so this compiles the
 * REAL emitted `@Serializable` class with the real kotlinx.serialization
 * compiler plugin and runs it on the JVM.
 *
 * Needs kotlinc + a JVM + the kotlinx-serialization jars (the differential
 * harness's `kotlinToolchain`). Without them the spec skips by name, except
 * under PYREON_REQUIRE_NATIVE_VALIDATE=1, where it fails; the sibling
 * string-level spec pins the same contract on the emit itself.
 */

// The real kotlinx-serialization and its compiler plugin: the harness's one lookup (CI's pinned download, or a Gradle
// cache). Under PYREON_REQUIRE_NATIVE_VALIDATE=1 a missing toolchain fails instead of skipping.
const TOOLCHAIN = kotlinToolchain()
const canRun = canRunKotlin()

const SRC = `
  type Event = { id: number; createdAt: number; name: string }
  export function C() {
    const q = useFetch<Event[]>('http://127.0.0.1:8787/e.json')
    const list = computed(() => q.data() ?? [])
    return <Stack><For each={list} by={(e) => e.id}>{(e) => <Text>{String(e.createdAt)}</Text>}</For></Stack>
  }
`

describe('a TS integer is a 64-bit Long on Kotlin (Swift Int parity)', () => {
  it('the emitted data class declares Long fields, not 32-bit Int', () => {
    const code = transform(SRC, { target: 'kotlin' }).code ?? ''
    expect(code).toContain('data class Event(var id: Long, var createdAt: Long, var name: String)')
    expect(code).not.toMatch(/var (id|createdAt): Int\b/)
  })

  it.runIf(canRun)('EXECUTES: decodes 3000000000 and does arithmetic past 2^31 on the JVM', () => {
    const code = transform(SRC, { target: 'kotlin' }).code ?? ''
    const cls = /@Serializable\ndata class Event\([^\n]*\)/.exec(code)?.[0]
    expect(cls).toBeDefined()
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-int64-'))
    const file = join(dir, 'main.kt')
    const jar = join(dir, 'p.jar')
    writeFileSync(
      file,
      [
        'import kotlinx.serialization.*',
        'import kotlinx.serialization.json.*',
        cls,
        'fun main() {',
        '  val es = Json.decodeFromString<List<Event>>("""[{"id":1,"createdAt":3000000000,"name":"a"},{"id":2,"createdAt":1726000000000,"name":"b"}]""")',
        '  println(es[0].createdAt)',
        '  println(es[1].createdAt + es[0].createdAt)',
        '}',
      ].join('\n'),
    )
    const cp = TOOLCHAIN!.classpath
    execFileSync('kotlinc', [file, '-cp', cp, `-Xplugin=${TOOLCHAIN!.plugin}`, '-include-runtime', '-d', jar], { stdio: 'pipe' })
    const out = execFileSync(JAVA, ['-cp', `${jar}:${cp}`, 'MainKt'], { encoding: 'utf8' }).trim().split('\n')
    expect(out).toEqual(['3000000000', '1729000000000'])
  })
})
