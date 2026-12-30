import { Card } from '../parts/Card'
import picture from '../picture.svg'
import '../styles/home.css'

export default function Home() {
  return (
    <main class="home">
      <img src={picture} alt="" />
      <Card />
    </main>
  )
}
