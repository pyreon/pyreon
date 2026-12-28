// Components that restyle another one, `styled(Base)`, and global styles that
// name the same element. Which of the two rules wins must not depend on the page:
// one that only the client renders, one from the server, and the same one after
// hydration. The node test renders the page
// for real and pins the output, the Chromium tests read the colours.
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import { createGlobalStyle } from '../globalStyle'
import { styled } from '../styled'

const button = (layer?: string) => styled('button', layer ? { layer } : undefined)`
  color: rgb(255, 0, 0);
  top: 1px;
`

const Early = createGlobalStyle`.early { color: rgb(9, 9, 9); }`

// Defined before the components they restyle are used, as in every module.
const Base = button()
const LiveBase = styled('button')`color: ${(p) => p.$base as string};`
// Between the components, so it wins over the first ones only.
const Between = createGlobalStyle`.between { color: rgb(0, 5, 5); }`
const Big = styled(Base)`color: rgb(0, 0, 255);`
const Bigger = styled(Big)`color: rgb(0, 128, 0);`

const LayerBase = button('rocketstyle')
const LayerBig = styled(LayerBase, { layer: 'rocketstyle' })`color: rgb(0, 0, 254);`

const Live = styled(Base)`color: ${(p) => p.$color as string};`

// The rule of a dynamic component is written when it renders, after the static ones.
const OverLive = styled(LiveBase)`color: rgb(10, 0, 0);`
const LiveOverLive = styled(LiveBase)`color: ${(p) => p.$color as string};`

// The CSS of an element on the page. A server can have it from an earlier request
// when the module loads, and a browser from the page.
export const earlier = (): VNode => h(LiveBase, { $base: 'rgb(17, 0, 0)' })
export const loadLater = (): ComponentFn => styled(styled('button')`color: rgb(17, 0, 0);`)`color: rgb(0, 17, 0);`

// The same CSS as an earlier component, and as the one two levels below.
const Unrelated = styled('i')`color: rgb(0, 0, 11);`
const LikeUnrelated = styled(Base)`color: rgb(0, 0, 11);`
const BackToBlue = styled(styled(styled('button')`color: rgb(0, 0, 12);`)`color: rgb(12, 0, 0);`)`color: rgb(0, 0, 12);`

const OnlyTop = styled(Base)`top: 2px;`
const Same = styled(Base)``
const LiveTop = styled(Base)`top: ${(p) => p.title as string};`

// Layers of the app come in the order of the definitions.
const Kit = button('kit')
const InApp = styled('i', { layer: 'app' })`top: 1px;`
const KitBig = styled(Kit, { layer: 'app' })`color: rgb(0, 0, 14);`

// Rules that need the class of `Base` on two elements.
const Item = styled('i')`
  color: rgb(15, 0, 0);
  & + & { color: rgb(0, 15, 0); }
  & & { color: rgb(0, 0, 15); }
`

const WideItem = styled(Item)`top: 2px;`

/** A component between two styled ones. */
export const plain = (Component: ComponentFn): ComponentFn => (props) => h(Component, props)
const OverPlain = styled(plain(Base))`color: rgb(0, 0, 13);`
const OverPlainLive = styled(plain(LiveTop))`color: rgb(0, 0, 16);`

const Late = createGlobalStyle`
  .late { color: rgb(0, 7, 7); }
  @media (min-width: 1px) { .late { left: 1px; } }
`

const LiveGlobal = createGlobalStyle`.themed { color: ${(p) => p.$color as string}; }`

/**
 * The colour each element has on every page: the outermost component that sets one
 * decides, and a global style that is defined after it. One that depends on a prop
 * comes after both.
 */
export const COLOURS = {
  base: 'rgb(255, 0, 0)',
  big: 'rgb(0, 0, 255)',
  bigger: 'rgb(0, 128, 0)',
  layered: 'rgb(0, 0, 254)',
  live: 'rgb(1, 2, 3)',
  overLive: 'rgb(10, 0, 0)',
  liveOverLive: 'rgb(0, 10, 0)',
  likeLater: 'rgb(0, 17, 0)',
  likeUnrelated: 'rgb(0, 0, 11)',
  backToBlue: 'rgb(0, 0, 12)',
  asLink: 'rgb(255, 0, 0)',
  overPlain: 'rgb(0, 0, 13)',
  overPlainLive: 'rgb(0, 0, 16)',
  inApp: 'rgb(0, 0, 14)',
  between: 'rgb(0, 5, 5)',
  betweenSame: 'rgb(0, 5, 5)',
  betweenTop: 'rgb(0, 5, 5)',
  betweenLive: 'rgb(0, 5, 5)',
  betweenBig: 'rgb(0, 0, 255)',
  item: 'rgb(15, 0, 0)',
  wideItem: 'rgb(0, 15, 0)',
  inItem: 'rgb(0, 0, 15)',
  lastItem: 'rgb(0, 15, 0)',
  early: 'rgb(255, 0, 0)',
  late: 'rgb(0, 7, 7)',
  themed: 'rgb(3, 2, 1)',
}

// The restyled component comes first: that is the order the server renders them in.
export const page = (): VNode =>
  h(
    'div',
    null,
    h(Live, { id: 'live', $color: 'rgb(1, 2, 3)' }, 'live'),
    h(OverLive, { id: 'overLive', $base: 'rgb(0, 10, 10)' }, 'over live'),
    h(LiveOverLive, { id: 'liveOverLive', $base: 'rgb(0, 10, 10)', $color: 'rgb(0, 10, 0)' }, 'live over live'),
    h(LiveOverLive, { id: 'likeLater', $base: 'rgb(17, 0, 0)', $color: 'rgb(0, 17, 0)' }, 'like a later module'),
    h(LikeUnrelated, { id: 'likeUnrelated' }, 'like unrelated'),
    h(BackToBlue, { id: 'backToBlue' }, 'back to blue'),
    h(OnlyTop, { id: 'asLink', as: 'a' }, 'as a link'),
    h(OverPlain, { id: 'overPlain' }, 'over plain'),
    h(OverPlainLive, { id: 'overPlainLive', title: '3px' }, 'over a live one'),
    h(InApp, null, 'in the app layer'),
    h(KitBig, { id: 'inApp' }, 'over a kit'),
    h(Bigger, { id: 'bigger' }, 'bigger'),
    h(Big, { id: 'big' }, 'big'),
    h(LayerBig, { id: 'layered' }, 'layered'),
    h(Base, { id: 'base' }, 'base'),
    h(Late, null),
    h(LiveGlobal, { $color: 'rgb(3, 2, 1)' }),
    h(Early, null),
    h(Between, null),
    h(OnlyTop, { id: 'betweenTop', class: 'between' }, 'between'),
    h(LiveTop, { id: 'betweenLive', class: 'between', title: '4px' }, 'between'),
    h(Same, { id: 'betweenSame', class: 'between' }, 'between'),
    h(Big, { id: 'betweenBig', class: 'between' }, 'between'),
    h(Base, { id: 'between', class: 'between' }, 'between'),
    h('p', null, h(Item, { id: 'item' }), h(WideItem, { id: 'wideItem' }, h(Item, { id: 'inItem' })), h(Item, { id: 'lastItem' })),
    h(Base, { id: 'early', class: 'early' }, 'early'),
    h(Base, { id: 'late', class: 'late' }, 'late'),
    h(Base, { id: 'themed', class: 'themed' }, 'themed'),
    h(Unrelated, null, 'unrelated'),
  )

export const colours = (root: Element): Record<string, string> =>
  Object.fromEntries([...root.querySelectorAll('[id]')].map((el) => [el.id, getComputedStyle(el).color]))
