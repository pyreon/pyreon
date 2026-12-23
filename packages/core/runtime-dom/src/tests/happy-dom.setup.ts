/**
 * What happy-dom lacks and the runtime writes. `defaultSelected` is the `selected`
 * attribute of an `<option>` in every browser. In happy-dom the write only made
 * a property of that name, so a mounted `<option selected>` had no attribute and
 * differed from the server's HTML in the tests alone.
 */
if (typeof HTMLOptionElement === 'function' && !('defaultSelected' in HTMLOptionElement.prototype)) {
  Object.defineProperty(HTMLOptionElement.prototype, 'defaultSelected', {
    configurable: true,
    enumerable: true,
    get(this: HTMLOptionElement): boolean {
      return this.hasAttribute('selected')
    },
    set(this: HTMLOptionElement, value: unknown) {
      this.toggleAttribute('selected', Boolean(value))
    },
  })
}
