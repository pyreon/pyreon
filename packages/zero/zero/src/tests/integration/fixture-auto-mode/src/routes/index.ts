import { h } from '@pyreon/core'

// No loader, no renderMode export — mode 'auto' infers 'ssg'.
export default function Home() {
  // Links for the speculation-rules check: two prerendered pages, one
  // server-rendered page (never speculated: the server would run its loader).
  return h(
    'main',
    null,
    h('h1', null, 'AUTO_INFERRED_SSG_HOME'),
    h('a', { href: '/blog/hello' }, 'post'),
    h('a', { href: '/ruled' }, 'ruled'),
    h('a', { href: '/posts' }, 'posts'),
  )
}
