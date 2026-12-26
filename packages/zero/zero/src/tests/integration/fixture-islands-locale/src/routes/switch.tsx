import { island } from '@pyreon/server/client'

export const hydrate = 'islands'

const Switcher = island(() => import('../islands/Switcher'), { name: 'Switcher', hydrate: 'load' })

export default function SwitchPage() {
  return (
    <main>
      <Switcher />
    </main>
  )
}
