// Secrets stay out of Android backups (#4981).
//
// `useSecureStorage` (and `@pyreon/auth`) keep their secrets AES-GCM-encrypted in app-private preferences,
// `pyreon_secure.xml`, under a key in the Android Keystore. The key is never backed up or transferred, so a restored
// copy of the file cannot be decrypted (reads return null) — but with `allowBackup="true"` and no rules the ciphertext
// itself still went to the backup and to a new device. The scaffold excludes it on every Android version (the
// pre-12 fullBackupContent and the 12+ dataExtractionRules, cloud backup AND device-to-device transfer), and every
// example app whose shared source stores secrets carries the same files.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ANDROID_BACKUP_RULES, ANDROID_DATA_EXTRACTION_RULES, buildScaffold } from '../scaffold'
import { exampleHostDirs } from './example-hosts'

const repo = fileURLToPath(new URL('../../../../../', import.meta.url))
const SECURE_FILE = 'pyreon_secure.xml'

/** The manifest with its XML comments removed — what Android actually reads. */
const live = (xml: string): string => xml.replace(/<!--[\s\S]*?-->/g, '')

function expectRules(manifest: string, backup: string | undefined, extraction: string | undefined, where: string): void {
  const app = /<application\b[^>]*>/.exec(live(manifest))?.[0] ?? ''
  expect(app, `${where}: application tag`).toContain('android:fullBackupContent="@xml/backup_rules"')
  expect(app, `${where}: application tag`).toContain('android:dataExtractionRules="@xml/data_extraction_rules"')
  expect(backup, `${where}: res/xml/backup_rules.xml`).toBe(ANDROID_BACKUP_RULES)
  expect(extraction, `${where}: res/xml/data_extraction_rules.xml`).toBe(ANDROID_DATA_EXTRACTION_RULES)
}

/** Whether an app's shared source stores secrets through the Keystore file. */
function storesSecrets(appDir: string): boolean {
  const src = join(appDir, 'src')
  if (!existsSync(src)) return false
  const walk = (dir: string): boolean =>
    readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) && /\b(useSecureStorage|useOidc)\(/.test(readFileSync(join(dir, e.name), 'utf8')),
    )

  return walk(src)
}

describe('Android backup rules keep useSecureStorage secrets out of backups', () => {
  it('the rules exclude the secure file from pre-12 backup, 12+ cloud backup and device transfer, and nothing else', () => {
    expect(live(ANDROID_BACKUP_RULES)).toContain(`<exclude domain="sharedpref" path="${SECURE_FILE}" />`)
    const extraction = live(ANDROID_DATA_EXTRACTION_RULES)
    for (const section of ['cloud-backup', 'device-transfer']) {
      const block = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(extraction)?.[1] ?? ''
      expect(block, section).toContain(`<exclude domain="sharedpref" path="${SECURE_FILE}" />`)
    }
    // An <include> would turn the rules into an allow-list and drop the rest of the app's data from backups.
    expect(live(ANDROID_BACKUP_RULES) + extraction).not.toContain('<include')
  })

  it('the file name is the one KeystoreSecureBackend writes', () => {
    const backend = readFileSync(join(repo, 'packages/fundamentals/storage/native/kotlin/com/pyreon/runtime/PyreonSecureStorageAndroid.kt'), 'utf8')
    expect(`${/PREFS_FILE: String = "([^"]+)"/.exec(backend)?.[1]}.xml`).toBe(SECURE_FILE)
  })

  it('the scaffold wires both rule files', () => {
    const files = buildScaffold({ name: 'my-app' })
    const get = (p: string) => files.find((f) => f.path === p)?.content
    expectRules(
      get('android/app/src/main/AndroidManifest.xml') ?? '',
      get('android/app/src/main/res/xml/backup_rules.xml'),
      get('android/app/src/main/res/xml/data_extraction_rules.xml'),
      'scaffold',
    )
  })

  const hosts = exampleHostDirs(repo, 'android').filter((d) => storesSecrets(join(repo, d, '..')))
  it('finds the example apps that store secrets', () => {
    expect(hosts.length).toBeGreaterThanOrEqual(3)
  })
  for (const host of hosts) {
    it(`${host} carries the same rules`, () => {
      const main = join(repo, host, 'app/src/main')
      const read = (p: string) => (existsSync(join(main, p)) ? readFileSync(join(main, p), 'utf8') : undefined)
      expectRules(read('AndroidManifest.xml') ?? '', read('res/xml/backup_rules.xml'), read('res/xml/data_extraction_rules.xml'), host)
    })
  }
})
