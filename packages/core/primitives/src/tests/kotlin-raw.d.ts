// Vite `?raw` imports (the WebView download-shim browser test reads the
// Kotlin runtime source as text to run the scripts it carries).
declare module '*.kt?raw' {
  const source: string
  export default source
}
