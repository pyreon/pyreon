/**
 * The codemod registry `pyreon upgrade` runs. Codemods may migrate any
 * `@pyreon/*` package (Pyreon versions in lockstep). A breaking (0.x minor)
 * changeset for `@pyreon/zero` must name one of these ids — or explain why
 * no codemod is possible — which `scripts/check-breaking-changeset-codemod.ts`
 * enforces.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readWorkspace, type Workspace } from '../nested-packages'
import { compareReleases } from '@pyreon/version-order'
import { upgradeCommand } from '../upgrade-command'
import { applyCodemod, failure, leaveBroken, sameLine } from './apply'
import { asyncOneComponent } from './async-one-component'
import { coreUpdateHooks } from './core-update-hooks'
import { formFieldErrorWrites } from './form-field-error-writes'
import { formRegisterNameLast } from './form-register-name-last'
import { formUseFormFields } from './form-use-form-fields'
import { internalExportsSubpath } from './internal-exports-subpath'
import { linkUnify } from './link-unify'
import { nativeCompilerValidators } from './native-compiler-validators'
import { routerGuardOrder } from './router-guard-order'
import { routerSearch } from './router-search'
import { oneName } from './one-name'
import { routerServerLoaderFunctions } from './router-server-loader-functions'
import { routerTabsFunction } from './router-tabs-function'
import { runtimeDomRenderToMount } from './runtime-dom-render-to-mount'
import { UpgradeStopped } from './stop'
import type { ByHand, Codemod, ProjectCodemod, ProjectFile } from './types'
import { uiCoreUseColorMode } from './ui-core-use-color-mode'
import { unistyleCssNames } from './unistyle-css-names'
import { urlStateDebounceMs } from './url-state-debounce-ms'
import { urlStateOwnRouter } from './url-state-own-router'
import { validationFieldIssueNames } from './validation-field-issue-names'
import { zeroOnePageCache } from './zero-one-page-cache'
import { zeroPlaceholderColor } from './zero-placeholder-color'
import { zeroRemoveI18nRouting } from './zero-remove-i18n-routing'
import { zeroRemoveViteOption } from './zero-remove-vite-option'
import { zeroRevalidateHandler } from './zero-revalidate-handler'
import { zeroSecurityDefaults } from './zero-security-defaults'
import { zeroSwitchLocale } from './zero-switch-locale'

export type { ByHand, Codemod, ProjectCodemod } from './types'

export type AnyCodemod = Codemod | ProjectCodemod

export const CODEMODS: readonly AnyCodemod[] = [
  zeroRemoveViteOption,
  zeroPlaceholderColor,
  urlStateDebounceMs,
  runtimeDomRenderToMount,
  routerServerLoaderFunctions,
  routerTabsFunction,
  formUseFormFields,
  internalExportsSubpath,
  validationFieldIssueNames,
  formFieldErrorWrites,
  zeroOnePageCache,
  linkUnify,
  routerSearch,
  urlStateOwnRouter,
  zeroRevalidateHandler,
  zeroSwitchLocale,
  zeroRemoveI18nRouting,
  zeroSecurityDefaults,
  formRegisterNameLast,
  asyncOneComponent,
  uiCoreUseColorMode,
  nativeCompilerValidators,
  oneName,
  coreUpdateHooks,
  routerGuardOrder,
  unistyleCssNames,
]

/** The newest version that has a codemod in this CLI. */
export function newestChange(all: readonly AnyCodemod[] = CODEMODS): string {
  return all.reduce((newest, c) => (compareReleases(c.introducedIn, newest) > 0 ? c.introducedIn : newest), '0.0.0')
}

/**
 * Codemods an upgrade from `from` to `to` crosses (`from < introducedIn <= to`),
 * oldest first so later migrations see earlier ones' output. Those that read
 * the project's types come last: the installed types are the ones of `from`,
 * whatever the per-file codemods wrote.
 */
export function selectCodemods(from: string, to: string, all: readonly AnyCodemod[] = CODEMODS): AnyCodemod[] {
  return all
    .filter((c) => compareReleases(from, c.introducedIn) < 0 && compareReleases(c.introducedIn, to) <= 0)
    .sort(
      (a, b) =>
        Number(isProjectWide(a)) - Number(isProjectWide(b)) ||
        compareReleases(a.introducedIn, b.introducedIn) ||
        a.id.localeCompare(b.id),
    )
}

function isProjectWide(c: AnyCodemod): c is ProjectCodemod {
  return 'transformProject' in c
}

export type IsDue = (codemod: AnyCodemod, path: string) => boolean

const isWanted =
  (codemods: readonly AnyCodemod[], isDue: IsDue = () => true) =>
  (path: string): boolean =>
    codemods.some((c) => c.matches(path) && isDue(c, path))

/**
 * The files `codemods` would read, but for where they are: build output by its
 * folder name, and files git tracks but ignores. A folder ends with `/`.
 */
export const unreadCode = (workspace: Workspace, codemods: readonly AnyCodemod[], isDue?: IsDue): string[] => workspace.skipped(isWanted(codemods, isDue))

export interface CodemodResult {
  id: string
  /** Files the codemod changed (or would change, in a dry run). */
  files: { path: string; next: string }[]
  /** The places it leaves to the author. */
  byHand: ({ path: string } & ByHand)[]
  /** `Codemod.note`, when it changed or found something. */
  note?: string
}

export interface RunOptions {
  /** Whether the caller writes the new contents: the lines under `byHand` are those of the files the author opens. */
  isWritten?: boolean | undefined
  workspace?: Workspace
  /** The upgrade that runs them, as a command to copy. */
  command?: string
  /** Which codemods the code of a file still needs, when packages on several versions are migrated together. */
  isDue?: IsDue
}

/**
 * Run `codemods` over the project at `root`. Pure w.r.t. the filesystem: returns
 * new contents.
 *
 * A package below `root` has versions of its own and is left out: its code changes together with them, by a run in its
 * folder.
 */
export function runCodemods(root: string, codemods: readonly AnyCodemod[], options: RunOptions = {}): CodemodResult[] {
  const { isWritten = false, workspace = readWorkspace(root), command = upgradeCommand({ target: newestChange() }), isDue = () => true } = options
  const paths = workspace.own.filter(isWanted(codemods))
  const onDisk = (path: string): string => readFileSync(join(root, path), 'utf-8')
  const current = new Map<string, string>()
  const seen: { result: CodemodResult; sources: ReadonlyMap<string, string> }[] = []
  for (const cm of codemods) {
    const files = paths.filter((path) => cm.matches(path) && isDue(cm, path)).map((path) => ({ path, source: current.get(path) ?? onDisk(path) }))
    const found = isProjectWide(cm) ? wholeProject(cm, root, files, command) : eachFile(cm, files)
    for (const f of found.files) current.set(f.path, f.next)
    const hasFound = found.files.length + found.byHand.length > 0
    seen.push({
      result: { id: cm.id, ...found, ...(hasFound && cm.note !== undefined && { note: cm.note }) },
      sources: new Map(files.map((f) => [f.path, f.source])),
    })
  }

  // Every codemod read the file as the ones before it had left it; the author opens the file on disk.
  return seen.map(({ result, sources }) => ({
    ...result,
    byHand: result.byHand.map((place) => {
      const source = sources.get(place.path)
      if (source === undefined) return place
      const opened = (isWritten ? current.get(place.path) : undefined) ?? onDisk(place.path)

      return { ...place, line: sameLine(source, place.line, opened) }
    }),
  }))
}

type Found = Pick<CodemodResult, 'files' | 'byHand'>

function eachFile(cm: Codemod, sources: readonly ProjectFile[]): Found {
  const files: CodemodResult['files'] = []
  const byHand: CodemodResult['byHand'] = []
  for (const { path, source } of sources) {
    const applied = applyCodemod(cm, source, path)
    if (applied.next !== null) files.push({ path, next: applied.next })
    for (const place of applied.byHand) byHand.push({ path, ...place })
  }

  return { files, byHand }
}

/** Such a codemod changes all of the project or nothing, and raised versions would keep it from running again. */
function wholeProject(cm: ProjectCodemod, root: string, files: readonly ProjectFile[], command: string): Found {
  try {
    return leaveBroken(cm, files, cm.transformProject(root, files, command))
  } catch (err) {
    throw new UpgradeStopped(`[Pyreon] ${cm.id}: ${failure(err)}. Nothing was changed. Please report it: https://github.com/pyreon/pyreon/issues`)
  }
}
