import { type LoaderContext, RouterView, useLoaderData, useParams } from '@pyreon/router'

export const loader = async ({ params }: LoaderContext) => `loaded for ${params.lang}`

export function layout() {
  const { lang } = useParams<{ lang: string }>()
  const data = useLoaderData<string>()

  return (
    <section lang={lang}>
      <p>{data()}</p>
      <RouterView />
    </section>
  )
}
