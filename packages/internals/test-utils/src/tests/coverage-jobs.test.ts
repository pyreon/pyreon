/** The coverage jobs of `ci-main.yml`: a package that one of them leaves out is measured by exactly one other. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseNameList, SERIAL_PACKAGES } from '../../../../../scripts/check-coverage'
import { parseWorkflowYaml, type YamlMap } from '../../../../../scripts/workflow-yaml'

const workflow = parseWorkflowYaml(readFileSync(resolve(import.meta.dirname, '../../../../../.github/workflows/ci-main.yml'), 'utf8')) as YamlMap
const env = workflow.env as Record<string, string>

/** The names that the coverage command of each job gets with `--only=` or `--skip=`, by the name of the job. */
function named(flag: 'only' | 'skip'): Record<string, string[]> {
  const jobs = Object.values(workflow.jobs as Record<string, YamlMap>)

  return Object.fromEntries(
    jobs.flatMap((job) =>
      (job.steps as YamlMap[]).flatMap(({ run }) => {
        const given = new RegExp(`bun run coverage -- .*--${flag}=(\\S+)`).exec(String(run ?? ''))?.[1]
        if (given === undefined) return []

        return [[job.name as string, [...parseNameList(given.replace(/\$(\w+)/g, (_, name: string) => env[name]!))]]]
      }),
    ),
  )
}

describe('the coverage jobs of ci-main.yml', () => {
  it('measure each package once', () => {
    const skipped = named('skip')
    const only = named('only')
    expect(Object.keys(skipped)).toEqual(['Coverage (Full)'])
    expect(Object.keys(only)).toEqual(['Coverage (Nested builds)', 'Coverage (Native)'])
    expect(Object.values(only).flat().sort()).toEqual(skipped['Coverage (Full)']!.sort())
  })

  it('run the suites that boot Vite builds in the job that has them one at a time', () => {
    expect(new Set(named('only')['Coverage (Nested builds)'])).toEqual(SERIAL_PACKAGES)
  })
})
