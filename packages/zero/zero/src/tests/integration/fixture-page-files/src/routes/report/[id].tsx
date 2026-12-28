import { useLoaderData } from '@pyreon/router'
import { Form, defineAction } from '@pyreon/zero/actions'
import ofAction from '../../files/of-action.svg'
import ofComponent from '../../files/of-component.svg'
import ofError from '../../files/of-error.svg'
import ofGetStaticPaths from '../../files/of-getStaticPaths.svg'
import ofGuard from '../../files/of-guard.svg'
import ofHelper from '../../files/of-helper.svg'
import ofLoader from '../../files/of-loader.svg'
import ofMeta from '../../files/of-meta.svg'
import ofMiddleware from '../../files/of-middleware.svg'
import ofOg from '../../files/of-og.svg'
import { Mail } from '../../files/mail'
import sheet from '../../files/sheet.css?url'

const helper = () => ofHelper

export const meta = { title: 'Report', image: ofMeta }

export const loader = () => ({ hero: ofLoader })

export const guard = () => {
  const names = [ofGuard, Mail.name, ...Object.values(import.meta.glob('../../files/of-glob.svg', { eager: true }))]

  return names.every((name) => name !== undefined)
}

export const middleware = [
  () => {
    if (ofMiddleware === '') return new Response(null, { status: 404 })
  },
]

export const getStaticPaths = () => (ofGetStaticPaths === '' ? [] : [{ params: { id: '1' } }])

export const og = () => (
  <svg width="1200" height="630">
    <image href={ofOg} />
  </svg>
)

export const action = defineAction(() => ofAction)

export const error = () => <img src={ofError} width="8" height="8" alt="" />

export default function Report() {
  const data = useLoaderData<{ hero: string }>()

  return (
    <main class="sheet">
      <link rel="stylesheet" href={sheet} />
      <img src={data().hero} width="8" height="8" alt="" />
      <img src={ofComponent} width="8" height="8" alt="" />
      <img src={helper()} width="8" height="8" alt="" />
      <Form action={action} />
    </main>
  )
}
