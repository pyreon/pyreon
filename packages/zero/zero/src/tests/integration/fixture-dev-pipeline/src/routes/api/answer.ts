// Answers whose sending fails: a header value HTTP cannot carry, a body that
// breaks after its first chunk.
export function GET({ url }: { url: URL }): Response {
  const header = url.searchParams.get('header')
  if (header !== null) return new Response('ok', { headers: { 'x-value': header } })
  let sent = false

  return new Response(
    new ReadableStream({
      pull(controller) {
        if (sent) controller.error(new Error('body failed'))
        else controller.enqueue(new TextEncoder().encode('first chunk'))
        sent = true
      },
    }),
  )
}
