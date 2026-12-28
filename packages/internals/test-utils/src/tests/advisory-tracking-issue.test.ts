// The tracking issue for high-severity advisories on main
// (scripts/advisory-tracking-issue.ts, run by dependency-audit.yml). It must be
// idempotent: one issue, the body follows the set, a comment only when the set
// changes, closed when the set is empty.

import { describe, expect, it } from 'vitest'
import {
  type ExistingIssue,
  fixedVersionFrom,
  installedIn,
  type ListedIssue,
  markerOf,
  planActions,
  registryUrl,
  renderBody,
  type SemverOps,
  setKey,
  TRACKING_TITLE,
  type TrackedAdvisory,
  trackingIssueAmong,
} from '../../../../../scripts/advisory-tracking-issue'

// The script passes Bun.semver; vitest runs under node. This covers the
// `>=a <b`, `<=a` and `<a` ranges the fixtures use, nothing more.
const parts = (v: string) => v.split('.').map(Number)

const order = (a: string, b: string): number => {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1
  return 0
}

const semver: SemverOps = {
  order,
  satisfies: (v, range) =>
    range.split(' ').every((c) => {
      const m = /^(>=|<=|<|>)(.+)$/.exec(c)!
      const o = order(v, m[2]!)
      return m[1] === '>=' ? o >= 0 : m[1] === '<=' ? o <= 0 : m[1] === '<' ? o < 0 : o > 0
    }),
}

const lock = {
  packages: {
    parse5: ['parse5@8.1.1', '', {}, 'sha'],
    'babel-plugin-jsx-dom-expressions/parse5': ['parse5@7.3.0', '', {}, 'sha'],
    '@pyreon/head': ['@pyreon/head@workspace:packages/core/head'],
    'parse5-htmlparser2-tree-adapter': ['parse5-htmlparser2-tree-adapter@7.0.0', '', {}, 'sha'],
    'old/aliased': ['parse5@7.1.0', '', {}, 'sha'],
  },
}

const parse5 = (over: Partial<TrackedAdvisory> = {}): TrackedAdvisory => ({
  pkg: 'parse5',
  id: 1253787,
  severity: 'high',
  title: 'parse5: denial of service through incorrect low-surrogate pairing',
  url: 'https://github.com/advisories/GHSA-wp8c-jm64-5g84',
  vulnerableVersions: '>=7.0.0 <8.1.1',
  ghsa: 'GHSA-wp8c-jm64-5g84',
  installed: [{ version: '7.3.0', path: 'babel-plugin-jsx-dom-expressions/parse5' }],
  fixedVersion: '8.1.1',
  ...over,
})

const picomatch = (): TrackedAdvisory => ({
  pkg: 'picomatch',
  id: 7,
  severity: 'high',
  title: 'picomatch ReDoS',
  url: 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf',
  vulnerableVersions: '<=4.0.7',
  ghsa: 'GHSA-fc5q-39xc-vjpf',
  installed: [{ version: '4.0.7', path: 'picomatch' }],
  fixedVersion: null,
})

const ctx = { sha: 'abcdef0123456789', runUrl: 'https://github.com/o/r/actions/runs/1' }
const ctx2 = { sha: '9999999999999999', runUrl: 'https://github.com/o/r/actions/runs/2' }

describe('installedIn', () => {
  it('lists only the locked copies inside the vulnerable range, with their lockfile path', () => {
    expect(installedIn(lock, 'parse5', '>=7.0.0 <8.1.1', semver)).toEqual([
      { version: '7.3.0', path: 'babel-plugin-jsx-dom-expressions/parse5' },
      { version: '7.1.0', path: 'old/aliased' },
    ])
  })

  it('matches the real package name, not a name prefix, and skips workspace entries', () => {
    expect(installedIn(lock, 'parse5', '', semver).map((i) => i.path)).not.toContain(
      'parse5-htmlparser2-tree-adapter',
    )
    expect(installedIn(lock, '@pyreon/head', '', semver)).toEqual([])
  })
})

describe('fixedVersionFrom', () => {
  it('finds the lowest stable release outside the range and above every vulnerable copy', () => {
    expect(
      fixedVersionFrom(['7.3.0', '8.1.0', '8.1.1', '8.2.0', '9.0.0-beta.1'], '>=7.0.0 <8.1.1', ['7.3.0'], semver),
    ).toBe('8.1.1')
  })

  it('is null when every published release is vulnerable (the acceptance case)', () => {
    expect(fixedVersionFrom(['4.0.5', '4.0.6', '4.0.7'], '<=4.0.7', ['4.0.7'], semver)).toBeNull()
  })

  it('does not count an older release below the range as a fix', () => {
    expect(fixedVersionFrom(['6.0.1', '7.3.0'], '>=7.0.0 <8.1.1', ['7.3.0'], semver)).toBeNull()
  })

  it('is unknown when no locked copy matched: an old release must not pass for the fix', () => {
    expect(fixedVersionFrom(['0.5.0', '7.3.0', '8.1.1'], '>=7.0.0 <8.1.1', [], semver)).toBeUndefined()
  })
})

describe('renderBody', () => {
  const body = renderBody([parse5(), picomatch()], ctx)

  it('lists package, version, path, GHSA and whether a fix exists', () => {
    expect(body).toContain(
      '| `parse5` | 7.3.0 | `babel-plugin-jsx-dom-expressions/parse5` | [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84) | high | yes, 8.1.1 |',
    )
    expect(body).toContain('| `picomatch` | 4.0.7 | `picomatch` | [GHSA-fc5q-39xc-vjpf]')
    expect(body).toContain('| no fixed release |')
    expect(renderBody([parse5({ fixedVersion: undefined })], ctx)).toContain('| unknown |')
  })

  it('tells the maintainer to dispatch the Release workflow once the fix is on main', () => {
    expect(body).toContain('run the `Release` workflow on `main` by hand')
    expect(body).toContain('that tests the old merge commit again')
  })

  // The audit data comes from the registry. A crafted URL once put a live
  // @mention into the body.
  it('puts no registry text into the body unless it is what it claims to be', () => {
    const evil = 'x) @someone [y](https://evil.example/'
    const crafted = parse5({
      pkg: `p\`${evil}`,
      severity: evil,
      url: `https://evil.example/GHSA-${evil}`,
      ghsa: `GHSA-${evil}`,
      title: evil,
      installed: [{ version: `1.0.0\`${evil}`, path: `a|b\`${evil}` }],
    })
    const rendered = renderBody([crafted], ctx)
    expect(rendered).not.toContain('@someone')
    expect(rendered).not.toContain('evil.example')
    expect(rendered).toContain('| (unreadable) | (unreadable) | (unreadable) | no valid GHSA id (id-1253787) | unknown |')
    expect(markerOf(rendered)).toBe('unreadable#id-1253787')

    const [comment] = planActions({ number: 1, body: renderBody([parse5()], ctx) }, [crafted], ctx2)
    expect((comment as { body: string }).body).not.toContain('@someone')
  })

  it('links the advisory from its validated id, not from the reported URL', () => {
    expect(renderBody([parse5({ url: 'https://evil.example/GHSA-wp8c-jm64-5g84' })], ctx)).toContain(
      '[GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84)',
    )
  })

  it('carries the set as a hidden marker', () => {
    expect(markerOf(body)).toBe('parse5#GHSA-wp8c-jm64-5g84,picomatch#GHSA-fc5q-39xc-vjpf')
  })
})

describe('setKey', () => {
  it('ignores order and duplicates', () => {
    expect(setKey([picomatch(), parse5(), parse5()])).toBe(setKey([parse5(), picomatch()]))
  })
})

describe('planActions', () => {
  const issue = (list: TrackedAdvisory[], c = ctx): ExistingIssue => ({ number: 42, body: renderBody(list, c) })

  it('creates the one issue when the set is non-empty and none is open', () => {
    const [a, ...rest] = planActions(null, [parse5()], ctx)
    expect(rest).toEqual([])
    expect(a).toMatchObject({ kind: 'create', title: TRACKING_TITLE })
  })

  it('does nothing on a push with the same set and the same details (only the run line differs)', () => {
    expect(planActions(issue([parse5()]), [parse5()], ctx2)).toEqual([])
  })

  it('rewrites the body without a comment when only the details change', () => {
    const actions = planActions(issue([parse5({ fixedVersion: undefined })]), [parse5()], ctx2)
    expect(actions.map((a) => a.kind)).toEqual(['edit'])
  })

  // The body's marker records that a change was reported. Written first, a
  // comment that then failed would never be posted.
  it('comments before it rewrites the body when the set changes', () => {
    const actions = planActions(issue([parse5()]), [parse5(), picomatch()], ctx2)
    expect(actions.map((a) => a.kind)).toEqual(['comment', 'edit'])
    const comment = actions[0] as { body: string }
    expect(comment.body).toContain('New: `picomatch GHSA-fc5q-39xc-vjpf`')
    expect(comment.body).not.toContain('Cleared')

    const shrink = planActions(issue([parse5(), picomatch()]), [picomatch()], ctx2)
    expect((shrink[0] as { body: string }).body).toContain('Cleared: `parse5 GHSA-wp8c-jm64-5g84`')
  })

  it('comments and closes when the set is empty', () => {
    expect(planActions(issue([parse5()]), [], ctx2)).toEqual([
      { kind: 'comment', number: 42, body: expect.stringContaining('No high-severity advisories on `999999999`') },
      { kind: 'close', number: 42 },
    ])
  })

  it('does nothing when the set is empty and no issue is open', () => {
    expect(planActions(null, [], ctx)).toEqual([])
  })
})

// The script rewrites and closes the issue it finds, so a wrong match would
// overwrite somebody else's.
describe('trackingIssueAmong', () => {
  const listed = (number: number, over: Partial<ListedIssue> = {}): ListedIssue => ({
    number,
    title: TRACKING_TITLE,
    body: 'b',
    author: 'github-actions[bot]',
    isPullRequest: false,
    ...over,
  })

  it('finds the bot\'s issue with the exact title', () => {
    expect(trackingIssueAmong([listed(7)])).toEqual({ number: 7, body: 'b' })
    expect(trackingIssueAmong([listed(7, { body: null })])).toEqual({ number: 7, body: '' })
  })

  it.each<[string, Partial<ListedIssue>]>([
    ['another issue of the bot', { title: '[main] CI is red' }],
    ['a title that only contains it', { title: `Re: ${TRACKING_TITLE}` }],
    ['the same title from somebody else', { author: 'somebody' }],
    ['the same title from a deleted account', { author: null }],
    ['a pull request with the title', { isPullRequest: true }],
  ])('leaves alone: %s', (_, over) => {
    expect(trackingIssueAmong([listed(3, over)])).toBeNull()
    expect(trackingIssueAmong([listed(3, over), listed(7)])?.number).toBe(7)
  })

  it('takes the oldest of two, whatever the order of the list', () => {
    expect(trackingIssueAmong([listed(9), listed(4)])?.number).toBe(4)
  })
})

describe('registryUrl', () => {
  it('encodes the whole name, scope separator included', () => {
    expect(registryUrl('parse5')).toBe('https://registry.npmjs.org/parse5')
    expect(registryUrl('@babel/core')).toBe('https://registry.npmjs.org/%40babel%2Fcore')
  })

  it('refuses anything that is not an npm package name', () => {
    for (const bad of ['../../evil', 'a/b/c', '@scope/a/b', 'UPPER', 'x?y=1', '', ' parse5', 'a#b'])
      {expect(registryUrl(bad)).toBeNull()}
  })
})

