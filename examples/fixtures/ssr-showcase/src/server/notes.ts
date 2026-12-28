/** Server-only notes for the `/action-invalidate` probe: its action writes them, `/api/notes` reads them. */
const notes: string[] = []

export function addNote(text: string): void {
  notes.push(text)
}

export function listNotes(): string[] {
  return [...notes]
}
