/**
 * A versioned, semantics-preserving source migration run by `pyreon upgrade`.
 *
 * A codemod applies when a project upgrades ACROSS `introducedIn` — i.e. the
 * project's lowest declared `@pyreon/*` version is below it and the upgrade
 * target is at or above it. It must be IDEMPOTENT (running it on already-
 * migrated source returns `null`) and must never change behaviour: when a
 * site is ambiguous, leave it and report it, the same bar `@pyreon/lint`
 * autofixes meet.
 */
export interface Codemod {
  /** Stable id a changeset cites (`Upgrade: codemod <id>`). kebab-case. */
  id: string
  /** The package whose breaking change this migrates. */
  package: `@pyreon/${string}`
  /** Further packages the same codemod migrates (one rewrite spanning several packages). */
  alsoMigrates?: readonly `@pyreon/${string}`[]
  /** First version that carries the breaking change (`x.y.z`). */
  introducedIn: string
  /** One sentence: what the codemod rewrites and why that is safe. */
  description: string
  /**
   * One sentence about the change as a whole, not about a place: what the author must know afterwards. `pyreon upgrade`
   * prints it when the codemod changed or found something. A place goes into `byHand`.
   */
  note?: string
  /** Which project files to offer to `transform` (repo-relative path test). */
  matches: (relPath: string) => boolean
  /** New source, or `null` when the file needs no change. */
  transform: (source: string, relPath: string) => string | null
  /**
   * The places this codemod leaves to the author: read from the source BEFORE the change, also when `transform` changes
   * nothing. `pyreon upgrade` lists each with file and line, and exits with code 2.
   */
  byHand?: (source: string, relPath: string) => readonly ByHand[]
}

/** A place that the author of the file has to change. */
export interface ByHand {
  /** From 1, in the source the codemod was given. `pyreon upgrade` turns it into the line of the file on disk. */
  line: number
  /** What to do there, in one sentence. The path and the line are printed in front of it. */
  message: string
}

export interface ProjectFile {
  /** Relative to the project, with `/`. */
  path: string
  source: string
}

/**
 * A migration that needs the project's types, so it sees all files at once. It runs after the per-file codemods, on
 * their output, while the packages the project upgrades from are still installed.
 */
export interface ProjectCodemod extends Omit<Codemod, 'transform' | 'byHand'> {
  transformProject: (
    root: string,
    files: readonly ProjectFile[],
    /** The upgrade that runs it, as a command to copy: a place that needs the old versions back names it. */
    command: string,
  ) => { files: { path: string; next: string }[]; byHand: ({ path: string } & ByHand)[] }
}
