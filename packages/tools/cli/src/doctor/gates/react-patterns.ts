/**
 * react-patterns gate — wraps `@pyreon/compiler:detectReactPatterns`.
 *
 * Catches "coming from React" mistakes: `useState` / `useEffect`,
 * `className` / `htmlFor`, `onChange` on inputs, React-package
 * imports, etc. The detector is already used standalone by the
 * pre-PR-2 `pyreon doctor` legacy path; this adapter just emits its
 * findings in the unified `Finding[]` shape so the v2 aggregator can
 * fold them into the score.
 *
 * `--fix` mode delegates to `migrateReactCode` and reports BOTH the
 * applied changes (as `info` findings) AND any residual diagnostics
 * the migration didn't auto-resolve.
 *
 * In an app on a compat layer only the files written for Pyreon are read.
 */

import * as fs from 'node:fs'
import * as path from 'node:path'

import {
  detectReactPatterns,
  hasReactPatterns,
  migrateReactCode,
} from '@pyreon/compiler/analyze'
import { compatLayerOf } from '@pyreon/lint/internal'

import type { Finding, GateResult } from '../types'
import { emptyScanResult } from '../utils/empty-scan'
import { collectAuditableSourceFiles, isCompatPackageFile } from '../utils/walk'
import {
  resolveWorkspaceRoots,
  type WorkspaceRoots,
} from '../utils/workspace-roots'

export interface ReactPatternsGateOptions {
  cwd: string
  /** Apply `migrateReactCode` to each file with React patterns (writes to disk). */
  fix?: boolean | undefined
  /**
   * Pre-resolved workspace roots (the orchestrator resolves once and
   * shares). Absent → resolved from `cwd`.
   */
  workspace?: WorkspaceRoots | undefined
}

export const runReactPatternsGate = async (
  opts: ReactPatternsGateOptions,
): Promise<GateResult> => {
  const start = Date.now()
  const findings: Finding[] = []
  // Workspace-declared package roots only, and NOT the `*-compat`
  // packages: a React/Vue/etc. compatibility shim exposing `useState` /
  // `className` is its literal purpose — flagging it is a definitional
  // false positive. The compat predicate runs on the repo-root-relative
  // path so a `-compat` parent dir OUTSIDE the repo can't false-match.
  const ws = opts.workspace ?? resolveWorkspaceRoots(opts.cwd)
  const files = collectAuditableSourceFiles(ws).filter(
    (f) => !isCompatPackageFile(path.relative(ws.repoRoot, f)),
  )
  // A pattern gate that matched no files must not read as a clean pass.
  if (files.length === 0) {
    return emptyScanResult('react-patterns', 'correctness', ws, start)
  }

  for (const file of files) {
    let code: string
    try {
      code = fs.readFileSync(file, 'utf-8')
    } catch {
      continue
    }
    if (!hasReactPatterns(code)) continue
    // A compat layer runs this file: its React is what the app is written in, and `--fix` must not rewrite it.
    if (compatLayerOf(file, code)) continue

    const relPath = path.relative(ws.repoRoot, file)

    if (opts.fix) {
      const migrated = migrateReactCode(code, relPath)
      if (migrated.changes.length > 0) {
        fs.writeFileSync(file, migrated.code, 'utf-8')
        for (const ch of migrated.changes) {
          findings.push({
            category: 'correctness',
            severity: 'info',
            code: `react-patterns/auto-fixed-${ch.type}`,
            gate: 'react-patterns',
            message: `Auto-fixed: ${ch.description}`,
            location: { path: file, relPath, line: ch.line },
          })
        }
      }
      // Patterns the migration left unconverted, positioned in the written file.
      for (const m of migrated.manual) {
        findings.push({
          category: 'correctness',
          severity: 'error',
          code: 'react-patterns/not-migrated',
          gate: 'react-patterns',
          message: m.message,
          location: { path: file, relPath, line: m.line, column: m.column },
          fix: m.suggested,
          fixable: false,
        })
      }
      const remaining = detectReactPatterns(migrated.code, relPath)
      for (const diag of remaining) {
        findings.push({
          category: 'correctness',
          severity: diag.fixable ? 'warning' : 'error',
          code: `react-patterns/${diag.code}`,
          gate: 'react-patterns',
          message: diag.message,
          location: {
            path: file,
            relPath,
            line: diag.line,
            column: diag.column,
          },
          fix: diag.suggested,
          fixable: diag.fixable,
        })
      }
    } else {
      const diagnostics = detectReactPatterns(code, relPath)
      for (const diag of diagnostics) {
        findings.push({
          category: 'correctness',
          severity: diag.fixable ? 'warning' : 'error',
          code: `react-patterns/${diag.code}`,
          gate: 'react-patterns',
          message: diag.message,
          location: {
            path: file,
            relPath,
            line: diag.line,
            column: diag.column,
          },
          fix: diag.suggested,
          fixable: diag.fixable,
        })
      }
    }
  }

  return {
    gate: 'react-patterns',
    category: 'correctness',
    findings,
    meta: { scanned: files.length, elapsedMs: Date.now() - start },
  }
}
