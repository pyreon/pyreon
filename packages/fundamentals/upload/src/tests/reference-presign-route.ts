// src/routes/api/s3/[action].ts
import { createPresignRoutes } from './reference-presign'
import { awsOps } from './reference-aws-ops'
import { currentUserId } from './reference-session'

interface ApiContext {
  request: Request
  params: Record<string, string>
}

const s3 = createPresignRoutes(awsOps, currentUserId)
const handle = ({ request, params }: ApiContext): Promise<Response> => s3(request, params.action ?? '')

export const GET = handle
export const POST = handle
export const DELETE = handle
