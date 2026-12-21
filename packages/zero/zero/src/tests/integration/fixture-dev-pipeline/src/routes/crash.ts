// A page that throws with no error page of its own: dev shows its error overlay.
export default function Crash(): never {
  throw new Error('crash page failed')
}
