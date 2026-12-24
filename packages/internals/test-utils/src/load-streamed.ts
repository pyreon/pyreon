/**
 * Put a streamed page into the document and run its OWN inline scripts (the
 * `__NS` helper and each swap call) in order, each as the document's current
 * script. `innerHTML` never runs scripts, and a swap written again in a test
 * would test the copy, not the shipped one. A script stays where it is unless it
 * removes itself: hydration meets it in a browser too.
 */
export function loadStreamed(html: string): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  host.innerHTML = html
  for (const script of [...host.querySelectorAll('script')]) {
    Object.defineProperty(document, 'currentScript', { value: script, configurable: true })
    // oxlint-disable-next-line no-eval
    ;(0, eval)(script.textContent!)
  }
  delete (document as { currentScript?: unknown }).currentScript

  return host
}
