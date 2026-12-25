import { revalidateHandler } from '@pyreon/zero/server'
import { server } from '../../entry-server'

export const POST = revalidateHandler({ onRevalidate: (path) => server.revalidateNow(path) })
