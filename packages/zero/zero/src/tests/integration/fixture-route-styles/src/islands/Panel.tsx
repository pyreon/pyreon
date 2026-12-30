import { Card } from '../parts/Card'
import '../styles/panel.css'
import { Counter } from '.'

export default function Panel() {
  return (
    <section class="panel">
      <Card />
      <Counter />
    </section>
  )
}
