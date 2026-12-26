import { listNotes } from '../../server/notes'

export function GET() {
  return Response.json(listNotes())
}
