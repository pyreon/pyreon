import { island } from '@pyreon/server/client'

// The build names an island that has no name.
export const Counter = island(() => import('./Counter'), { hydrate: 'load' })
export const Panel = island(() => import('./Panel'), { name: 'Panel', hydrate: 'load' })
export const Footer = island(() => import('./Footer'), { name: 'Footer', hydrate: 'never' })
export const Notice = island(() => import('./Notice'), { name: 'Notice', hydrate: 'load' })
export const Hint = island(() => import('./Hint'), { name: 'Hint', hydrate: 'load' })
