import { useHead } from '@pyreon/head'
import { Card } from '../parts/Card'
import '../styles/about.css'

export default function About() {
  useHead({ title: 'About' })

  return (
    <main class="about">
      <Card />
    </main>
  )
}
