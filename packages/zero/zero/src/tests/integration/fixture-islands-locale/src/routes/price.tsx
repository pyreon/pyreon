import { island } from '@pyreon/server/client'

export const hydrate = 'islands'

const Price = island(() => import('../islands/Price'), { name: 'Price', hydrate: 'load' })

export default function PricePage() {
  return (
    <main>
      <Price />
    </main>
  )
}
