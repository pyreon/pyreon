import type { Definition, Root } from 'mdast'
import { visit } from '../visit'

/** `[text][id]` and `![alt][id]` become the link and the image that `[id]: /url` stands for. The first `[id]` counts. */
export function remarkReferences() {
  return (tree: Root): void => {
    const targets = new Map<string, Definition>()

    visit(tree, 'definition', (node) => {
      if (!targets.has(node.identifier)) targets.set(node.identifier, node)
    })

    visit(tree, (node) => {
      if (node.type !== 'linkReference' && node.type !== 'imageReference') return
      const target = targets.get(node.identifier)
      if (!target) return
      const type = node.type === 'linkReference' ? 'link' : 'image'
      Object.assign(node, { type, url: target.url, title: target.title })
    })
  }
}
