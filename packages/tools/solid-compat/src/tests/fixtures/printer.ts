/** Prints a page with a number for each element: the same one while it is the same element. */
export function printer(): (page: Node) => string {
  const numbers = new WeakMap<Element, number>()
  let made = 0
  const print = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (!(node instanceof Element)) return ''
    if (!numbers.has(node)) numbers.set(node, ++made)
    // The layer writes the first state of a field as its attribute or content too, for the reset of a form.
    const field = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement ? node : undefined
    // An empty `class` is as good as none, and its names may have any order.
    const attributes = [...node.attributes]
      .map(({ name, value }) => [name, name === 'class' ? value.split(' ').toSorted().join(' ') : value])
      .filter(([name, value]) => (name === 'class' ? value !== '' : name !== 'selected' && !(field && (name === 'value' || name === 'checked'))))
      .map(([name, value]) => ` ${name}="${value}"`)
      .toSorted()
      .join('')
    const typed = field ? ` now="${node instanceof HTMLInputElement && node.type === 'checkbox' ? node.checked : field.value}"` : ''
    const focus = document.activeElement === node ? ' focus' : ''

    return `<${node.localName} ${numbers.get(node)}${attributes}${typed}${focus}>${field instanceof HTMLTextAreaElement ? '' : [...node.childNodes].map(print).join('')}</>`
  }

  return (page) => [...page.childNodes].map(print).join('')
}
