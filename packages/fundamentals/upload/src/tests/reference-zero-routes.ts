// src/routes/api/uploads/[...path].ts
import { chunkedHandler } from './reference-chunked'
import { currentUserId } from './reference-session'

interface ApiContext {
  request: Request
}

const handle = ({ request }: ApiContext): Promise<Response> => chunkedHandler(request, currentUserId, '/api/uploads')

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
