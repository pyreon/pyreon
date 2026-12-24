// The optional peers of <Math> and <Mermaid>, as far as those use them. Neither is installed here: Mermaid alone brings more than
// a hundred packages.

declare module 'katex' {
  export function renderToString(source: string, options?: { displayMode?: boolean; throwOnError?: boolean; trust?: boolean }): string
}

declare module 'mermaid' {
  const mermaid: {
    initialize(config: { startOnLoad: boolean; securityLevel: 'strict' }): void
    render(id: string, source: string): Promise<{ svg: string }>
  }
  export default mermaid
}
