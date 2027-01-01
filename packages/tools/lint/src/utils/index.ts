export {
  getJSXAttribute,
  getJSXTagName,
  getSpan,
  hasJSXAttribute,
  hasJSXChild,
  isArrayMapCall,
  isBrowserGlobal,
  isCallTo,
  isCallToAny,
  isDestructuring,
  isFunction,
  isInsideDevGuard,
  isInsideFunction,
  isInsideJSX,
  isInsideOnMount,
  isInsideTypeofGuard,
  isJSXElement,
  isLogicalAndWithJSX,
  isMemberCallTo,
  isPeekCall,
  isSetCall,
  isTernaryWithJSX,
} from './ast'
export {
  BROWSER_GLOBALS,
  CONTEXT_APIS,
  extractImportInfo,
  getLocalName,
  HEAVY_PACKAGES,
  importsName,
  isPyreonImport,
  isPyreonPackage,
  JSX_COMPONENTS,
  LIFECYCLE_APIS,
  PYREON_PREFIX,
  REACTIVITY_APIS,
} from './imports'
export { LineIndex } from './source'

/** Supported JS/TS file extensions for linting. */
export const JS_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs'])

export function getExtension(filePath: string): string {
  const lastDot = filePath.lastIndexOf('.')
  return lastDot === -1 ? '' : filePath.slice(lastDot)
}

type OxcLang = 'jsx' | 'tsx' | 'ts' | 'js' | 'dts'

export function getLang(ext: string): OxcLang {
  if (ext === '.tsx' || ext === '.jsx') return 'tsx'
  if (ext === '.ts' || ext === '.mts') return 'ts'
  return 'js'
}

/** Check if a file path has a supported JS/TS extension. */
export function hasJsExtension(filePath: string): boolean {
  const ext = filePath.slice(filePath.lastIndexOf('.'))
  return JS_EXTENSIONS.has(ext)
}
