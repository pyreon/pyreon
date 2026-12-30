import { type LoaderContext, redirect, RouterView, useLoaderData } from '@pyreon/router'
import { type Middleware, useRequestLocals } from '@pyreon/server'

export const middleware: Middleware = (ctx) => {
  const user = ctx.req.headers.get('x-user')
  if (user) ctx.locals.user = user
}

export function loader({ request }: LoaderContext) {
  if (request?.headers.get('x-signed-out')) throw redirect('/login', 307)

  return { language: request?.headers.get('accept-language') ?? 'none' }
}

export function layout() {
  const data = useLoaderData<{ language: string }>()
  const { user } = useRequestLocals()

  return (
    <div>
      <p>{`language:${data().language}`}</p>
      <p>{`user:${String(user)}`}</p>
      <RouterView />
    </div>
  )
}
