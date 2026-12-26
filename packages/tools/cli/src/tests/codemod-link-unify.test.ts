/**
 * `link-unify`: one `Link` from the router (zero re-exports it), with `to`,
 * `prefetch="intent"` and the router's `useLink()` member names.
 */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { linkUnify } from '../codemods/link-unify'

const run = (src: string, path = 'a.tsx') => linkUnify.transform(src, path)
const lines = (...l: string[]) => `${l.join('\n')}\n`

describe('link-unify', () => {
  it('renames RouterLink and RouterLinkProps everywhere they are used', () => {
    expect(
      run(
        lines(
          `import { RouterLink, type RouterLinkProps, RouterView } from '@pyreon/router'`,
          `const Nav = (p: RouterLinkProps) => <RouterLink {...p}>Home</RouterLink>`,
          `const links = { RouterLink }`,
        ),
      ),
    ).toBe(
      lines(
        `import { Link, type LinkProps, RouterView } from '@pyreon/router'`,
        `const Nav = (p: LinkProps) => <Link {...p}>Home</Link>`,
        `const links = { RouterLink: Link }`,
      ),
    )
  })

  it('keeps the old local name when `Link` already means something else in the file', () => {
    expect(
      run(lines(`import { RouterLink } from '@pyreon/router'`, `import { Link } from './ui'`, `const a = <Link><RouterLink to="/" /></Link>`)),
    ).toBe(
      lines(`import { Link as RouterLink } from '@pyreon/router'`, `import { Link } from './ui'`, `const a = <Link><RouterLink to="/" /></Link>`),
    )
  })

  it('keeps the local name of an aliased import and the public name of a re-export', () => {
    expect(run(`import { RouterLink as L } from '@pyreon/router'\nconst a = <L to="/" />\n`)).toBe(
      `import { Link as L } from '@pyreon/router'\nconst a = <L to="/" />\n`,
    )
    expect(run(`export { RouterLink } from '@pyreon/router'\n`, 'a.ts')).toBe(`export { Link as RouterLink } from '@pyreon/router'\n`)
  })

  it('does not touch members and attributes that merely share the name', () => {
    expect(run(`import { RouterLink } from '@pyreon/router'\nconst a = <RouterLink to={kit.RouterLink} />\n`)).toBe(
      `import { Link } from '@pyreon/router'\nconst a = <Link to={kit.RouterLink} />\n`,
    )
  })

  it('rewrites a namespace import', () => {
    expect(run(`import * as R from '@pyreon/router'\nconst a = <R.RouterLink to="/" />\n`)).toBe(
      `import * as R from '@pyreon/router'\nconst a = <R.Link to="/" />\n`,
    )
  })

  it("turns zero's href into to, in JSX and in h()", () => {
    expect(
      run(
        lines(
          `import { Link } from '@pyreon/zero/link'`,
          `const a = <Link href="/a" class="x">A</Link>`,
          `const b = h(Link, { href, class: 'x' })`,
          `const c = h(Link, { href: '/c' })`,
          `const d = <a href="/d">D</a>`,
        ),
      ),
    ).toBe(
      lines(
        `import { Link } from '@pyreon/zero/link'`,
        `const a = <Link to="/a" class="x">A</Link>`,
        `const b = h(Link, { to: href, class: 'x' })`,
        `const c = h(Link, { to: '/c' })`,
        `const d = <a href="/d">D</a>`,
      ),
    )
  })

  it("leaves another package's Link alone, and the router's own href", () => {
    expect(run(`import { useRouter } from '@pyreon/router'\nimport { Link } from './ui'\nconst a = <Link href="/a" />\n`)).toBeNull()
    expect(run(`import { Link } from '@pyreon/router'\nconst a = <Link to="/a" />\n`)).toBeNull()
  })

  it("turns prefetch hover into intent, also in a ternary, and only on links", () => {
    expect(
      run(
        lines(
          `import { RouterLink } from '@pyreon/router'`,
          `const a = <RouterLink to="/a" prefetch="hover" />`,
          `const b = <RouterLink to="/b" prefetch={slow ? 'none' : 'hover'} />`,
          `const c = <Card prefetch="hover" />`,
        ),
      ),
    ).toBe(
      lines(
        `import { Link } from '@pyreon/router'`,
        `const a = <Link to="/a" prefetch="intent" />`,
        `const b = <Link to="/b" prefetch={slow ? 'none' : 'intent'} />`,
        `const c = <Card prefetch="hover" />`,
      ),
    )
  })

  it("renames the members of zero's useLink() result", () => {
    expect(
      run(
        lines(
          `import { useLink } from '@pyreon/zero/link'`,
          `const link = useLink(props)`,
          `const { handleClick, handleMouseEnter: warm } = useLink(props)`,
          `const a = <a ref={link.ref} onClick={link.handleClick} onMouseEnter={link.handleMouseEnter} onTouchStart={link.handleTouchStart} />`,
          `form.handleClick()`,
        ),
      ),
    ).toBe(
      lines(
        `import { useLink } from '@pyreon/zero/link'`,
        `const link = useLink(props)`,
        `const { navigate: handleClick, prefetch: warm } = useLink(props)`,
        `const a = <a ref={link.ref} onClick={link.navigate} onMouseEnter={link.prefetch} onTouchStart={link.prefetch} />`,
        `form.handleClick()`,
      ),
    )
  })

  it('is idempotent', () => {
    for (const src of [
      `import { RouterLink } from '@pyreon/router'\nconst a = <RouterLink to="/" prefetch="hover" />\n`,
      `import { RouterLink } from '@pyreon/router'\nimport { Link } from './ui'\nconst a = [<Link />, <RouterLink to="/" />]\n`,
      `import { Link, useLink } from '@pyreon/zero/link'\nconst { handleClick } = useLink(p)\nconst a = <Link href="/" />\n`,
      `export { RouterLink } from '@pyreon/router'\n`,
    ]) {
      const once = run(src)
      expect(once).not.toBeNull()
      expect(run(once as string)).toBeNull()
    }
  })

  it('is registered and selected for an upgrade that crosses 0.60.0', () => {
    expect(CODEMODS).toContain(linkUnify)
    expect(selectCodemods('0.59.1', '0.60.0')).toContain(linkUnify)
  })
})
