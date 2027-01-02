/**
 * A component lives here as it does in Vue: its setup runs once, its props stay
 * live, and it keeps its state and its elements until its place goes. Every
 * page runs on Vue itself and on this layer. After each step both must agree on
 * what it shows, on which elements were kept, and on everything that ran, in
 * its order. `vue-parity.browser.test.ts` runs them in Chromium.
 */
import { instancePages } from './fixtures/instance-pages'
import { compare } from './fixtures/two-sides'

it.each(instancePages)('a page on Vue and here: %s', (_name, open, differences) => compare(open, differences))
