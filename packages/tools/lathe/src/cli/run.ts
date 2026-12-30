/**
 * `lathe generate` / `lathe check`.
 *
 * Pure argv parsing and a run function that takes its filesystem as an
 * injected surface, so every branch is unit-testable without a temp dir. The
 * bin (`cli/main.ts`) is the only thing that binds it to the real `node:fs`.
 */

import {
  ALL_PLUGINS,
  resolveProjects,
  type ClientName,
  type LatheSection,
  type PluginName,
  type ResolvedConfig,
  type ValidatorName,
  validRefOrigin,
} from "../core/config";
import { ALL_CLIENTS } from "../emit/client-runtime";
import { ALL_VALIDATORS } from "../emit/validator";
import { formatFiles } from "../core/format";
import { generateAsync, type GenerateResult } from "../core/generate";
import {
  noteSeverity,
  type IrNote,
  type IrNoteSeverity,
  type OperationReach,
} from "../core/ir";
import { OUTPUT_MANIFEST, orphanedPaths } from "../core/output-manifest";
import {
  diffCommittedSurface,
  type ApiSurface,
  type SurfaceChange,
} from "../core/surface";
import {
  reconcileReach,
  resolveNativeCompiler,
  verifyNative,
  worstVerdict,
  type NativeProject,
} from "../verify/lower";
import { closest } from "../core/suggest";
import { byTag } from "../emit/client";
import { lacksNativeType } from "../emit/native-gaps";
import { tagFile } from "../core/naming";
import {
  CONTRACT_FORMATS,
  contractDiff,
  readContractSide,
  renderContractDiff,
  type ContractDiff,
  type ContractFormat,
  type ContractSide,
} from "../core/contract";
import { SOURCE_TOOLS } from "./init/init";
import type { SourceTool } from "./init/migrate";
import { renderDiffText, renderRun } from "./report";
import { pluginsFromModule } from "./plugin-exports";
import type { LathePlugin } from "../core/plugin";
import { fetchRemoteParts } from './remote-refs'

export interface Argv {
  command: "generate" | "check" | "pull" | "diff" | "init" | "help" | "version";
  /**
   * Positional spec path, overriding config. For `pull`, the URL. For `diff`,
   * the BEFORE side.
   */
  input?: string | undefined;
  /** `diff` only: the AFTER side. */
  compare?: string | undefined;
  /** `diff` only: how the report is rendered. `--json` means `json`. */
  format?: ContractFormat | undefined;
  /** `pull` only: where to write the spec, overriding the configured `input`. */
  dest?: string | undefined;
  output?: string | undefined;
  target?: "web" | "multiplatform" | undefined;
  /**
   * Built-in names, and third-party plugin module specifiers (`./x.ts`,
   * `lathe-plugin-msw`) that `run` resolves through `Fs.importModule`.
   */
  plugins?: readonly string[] | undefined;
  client?: ClientName | undefined;
  validator?: ValidatorName | undefined;
  baseUrl?: string | undefined;
  /** An explicit config file, instead of searching upward from the cwd. */
  config?: string | undefined;
  /** `pull` only: extra request headers, `Name: value`. Repeatable. */
  headers: string[];
  /** `pull` only: other origins a referenced document may come from. Repeatable. */
  refOrigins: string[];
  /** `pull` only: sent as `Authorization: Bearer <token>`. */
  token?: string | undefined;
  strictNative: boolean;
  /** Exit non-zero when the spec change breaks the existing client contract. */
  failOnBreaking: boolean;
  json: boolean;
  /** Regenerate whenever a spec changes, instead of exiting after one pass. */
  watch: boolean;
  /** Report what `generate` WOULD write and remove, and touch nothing. */
  dryRun: boolean;
  /** `init` only: the tool to migrate from, instead of detecting it. */
  from?: SourceTool | undefined;
  /** `init` only: answer every question with its default. */
  yes: boolean;
  /** `init` only: write the config but do not run the first generate. */
  noGenerate: boolean;
  /**
   * Colour the terminal report: the `--color` / `--no-color` flag, or the
   * level the bin resolved (0 plain, 1 sixteen colours, 2 256 colours, 3
   * truecolor).
   * `undefined` means "decide from the environment", which only the bin can
   * do; the pure run defaults to plain.
   */
  color?: boolean | 0 | 1 | 2 | 3 | undefined;
  /**
   * Everything the parser refused: an unknown flag, a missing or invalid
   * value, an unknown command. A non-empty list means the run does NOTHING.
   */
  errors: string[];
}

const COMMANDS = [
  "generate",
  "check",
  "pull",
  "diff",
  "init",
  "help",
  "version",
] as const;
const TARGETS = ["web", "multiplatform"] as const;

/**
 * Every flag, with whether it takes a value.
 *
 * ONE table, read by the parser, the did-you-mean suggester and the help
 * test. An unknown flag used to be IGNORED -- `lathe generate --josn` wrote a
 * client and printed a human report, and `--targt native` generated for the
 * web -- so a typo was indistinguishable from a flag that works.
 */
const FLAGS: Readonly<Record<string, "bool" | "value">> = {
  "--json": "bool",
  "--watch": "bool",
  "-w": "bool",
  "--strict-native": "bool",
  "--fail-on-breaking": "bool",
  "--dry-run": "bool",
  "--color": "bool",
  "--no-color": "bool",
  "--help": "bool",
  "-h": "bool",
  "--version": "bool",
  "-v": "bool",
  "--target": "value",
  "--out": "value",
  "--output": "value",
  "--base-url": "value",
  "--client": "value",
  "--validator": "value",
  "--plugins": "value",
  "--config": "value",
  "--header": "value",
  "--ref-origin": "value",
  "--token": "value",
  "--format": "value",
  "--from": "value",
  "--yes": "bool",
  "-y": "bool",
  "--no-generate": "bool",
};

/** The flag names a user could have meant, for "did you mean" hints. */
export const KNOWN_FLAGS: readonly string[] = Object.keys(FLAGS);

export function parseArgv(args: readonly string[]): Argv {
  const out: Argv = {
    command: "help",
    headers: [],
    refOrigins: [],
    strictNative: false,
    failOnBreaking: false,
    json: false,
    watch: false,
    dryRun: false,
    yes: false,
    noGenerate: false,
    errors: [],
  };
  const rest: string[] = [];
  let helpRequested = false;
  let versionRequested = false;
  const oneOf = <T extends string>(
    flag: string,
    value: string,
    allowed: readonly T[],
  ): T | undefined => {
    if ((allowed as readonly string[]).includes(value)) return value as T;
    out.errors.push(
      `\`${flag}\` must be one of ${allowed.join(", ")}; got \`${value}\`.${hint(value, allowed)}`,
    );
    return undefined;
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--") {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (!a.startsWith("-") || a === "-") {
      rest.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = a.startsWith("--") && eq > 0 ? a.slice(0, eq) : a;
    const kind = FLAGS[name];
    if (!kind) {
      out.errors.push(`unknown option \`${name}\`.${hint(name, KNOWN_FLAGS)}`);
      continue;
    }
    let value: string | undefined;
    if (kind === "value") {
      if (eq > 0 && name !== a) {
        value = a.slice(eq + 1);
      } else {
        const next = args[i + 1];
        // A value that looks like a FLAG is not a value: `--out --json` must
        // not write the tree into a directory named `--json`.
        if (next === undefined || (next.startsWith("-") && next !== "-")) {
          out.errors.push(`\`${name}\` needs a value.`);
          continue;
        }
        value = next;
        i++;
      }
    } else if (eq > 0 && name !== a) {
      out.errors.push(`\`${name}\` takes no value.`);
      continue;
    }
    switch (name) {
      case "--json":
        out.json = true;
        break;
      case "--watch":
      case "-w":
        out.watch = true;
        break;
      case "--strict-native":
        out.strictNative = true;
        break;
      case "--fail-on-breaking":
        out.failOnBreaking = true;
        break;
      case "--dry-run":
        out.dryRun = true;
        break;
      case "--color":
        out.color = true;
        break;
      case "--no-color":
        out.color = false;
        break;
      case "--help":
      case "-h":
        helpRequested = true;
        break;
      case "--version":
      case "-v":
        versionRequested = true;
        break;
      case "--target":
        out.target = oneOf(name, value as string, TARGETS);
        break;
      case "--out":
      case "--output":
        out.output = value;
        break;
      case "--base-url":
        out.baseUrl = value;
        break;
      case "--client":
        out.client = oneOf(name, value as string, ALL_CLIENTS);
        break;
      case "--validator":
        out.validator = oneOf(name, value as string, ALL_VALIDATORS);
        break;
      case "--plugins":
        // A name that is not a built-in is a third-party plugin MODULE; it is
        // loaded (and refused, with a did-you-mean, if it cannot be) by `run`.
        out.plugins = (value as string)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case "--config":
        out.config = value;
        break;
      case "--header":
        if (!/^[^:\s]+:/.test(value as string)) {
          out.errors.push(
            `\`--header\` takes \`Name: value\`; got \`${value}\`.`,
          );
        } else {
          out.headers.push(value as string);
        }
        break;
      case "--ref-origin":
        try {
          out.refOrigins.push(validRefOrigin(value as string));
        } catch (err) {
          out.errors.push((err as Error).message.replace("[Pyreon] lathe: refOrigins entry", "`--ref-origin`"));
        }
        break;
      case "--token":
        out.token = value;
        break;
      case "--format":
        out.format = oneOf(name, value as string, CONTRACT_FORMATS);
        break;
      case "--from":
        out.from = oneOf(name, value as string, SOURCE_TOOLS);
        break;
      case "--yes":
      case "-y":
        out.yes = true;
        break;
      case "--no-generate":
        out.noGenerate = true;
        break;
    }
  }

  const verb = rest[0];
  if (verb !== undefined && (COMMANDS as readonly string[]).includes(verb)) {
    out.command = verb as Argv["command"];
    const positional = rest.slice(1);
    const max =
      verb === "pull" || verb === "diff"
        ? 2
        : verb === "generate" || verb === "check" || verb === "init"
          ? 1
          : 0;
    if (positional[0] !== undefined) out.input = positional[0];
    if (verb === "pull" && positional[1] !== undefined)
      out.dest = positional[1];
    if (verb === "diff" && positional[1] !== undefined)
      out.compare = positional[1];
    if (verb === "diff" && positional.length < 2) {
      out.errors.push(
        "`diff` takes two files: `lathe diff <before> <after>` (a spec or an api-surface.json each).",
      );
    }
    for (const extra of positional.slice(max))
      out.errors.push(`unexpected argument \`${extra}\`.`);
  } else if (verb !== undefined) {
    // `lathe ./openapi.yaml` -- a bare PATH is `generate`. A bare WORD is
    // almost always a mistyped command (`lathe generat`), and treating it as a
    // spec path reports "spec not found at generat", which reads as a missing
    // file rather than a typo.
    if (/[./\\]/.test(verb)) {
      out.command = "generate";
      out.input = verb;
      for (const extra of rest.slice(1))
        out.errors.push(`unexpected argument \`${extra}\`.`);
    } else {
      out.errors.push(`unknown command \`${verb}\`.${hint(verb, COMMANDS)}`);
    }
  }
  // `--help` WINS over the verb. `lathe generate --help` previously ran a
  // generate: the one flag a user types when they are unsure wrote a
  // client into their repo instead of explaining itself. Every CLI they
  // know (`git commit --help`, `npm install --help`) prints help there.
  if (versionRequested) out.command = "version";
  if (helpRequested) out.command = "help";
  if (out.command === "pull" && (out.dryRun || out.watch)) {
    out.errors.push(
      `\`${out.dryRun ? "--dry-run" : "--watch"}\` does not apply to \`pull\`.`,
    );
  }
  if (
    out.command !== "pull" &&
    (out.headers.length > 0 || out.token !== undefined || out.refOrigins.length > 0)
  ) {
    out.errors.push("`--header`, `--token` and `--ref-origin` only apply to `lathe pull`.");
  }
  if (out.format !== undefined && out.command !== "diff") {
    out.errors.push("`--format` only applies to `lathe diff`.");
  }
  if (out.command === "diff") {
    if (out.json) out.format = "json";
    for (const [flag, set] of [
      ["--watch", out.watch],
      ["--dry-run", out.dryRun],
      ["--strict-native", out.strictNative],
      ["--target", out.target !== undefined],
      ["--out", out.output !== undefined],
      ["--plugins", out.plugins !== undefined],
      ["--client", out.client !== undefined],
      ["--validator", out.validator !== undefined],
      ["--base-url", out.baseUrl !== undefined],
      ["--config", out.config !== undefined],
    ] as const) {
      if (set)
        out.errors.push(
          `\`${flag}\` does not apply to \`diff\`, which generates nothing.`,
        );
    }
  }
  if (
    out.command !== "init" &&
    (out.from !== undefined || out.yes || out.noGenerate)
  ) {
    out.errors.push(
      "`--from`, `--yes` and `--no-generate` only apply to `lathe init`.",
    );
  }
  if (
    out.command === "init" &&
    (out.watch || out.failOnBreaking || out.strictNative)
  ) {
    out.errors.push(
      "`--watch`, `--fail-on-breaking` and `--strict-native` do not apply to `init`; run `lathe generate` with them afterwards.",
    );
  }
  if (out.command === "check" && out.dryRun) {
    out.errors.push("`--dry-run` is implied by `check`, which never writes.");
  }
  return out;
}

/** ` Did you mean \`x\`?` when something close exists, else `''`. */
function hint(input: string, candidates: readonly string[]): string {
  const best = closest(input, candidates);
  return best ? ` Did you mean \`${best}\`?` : "";
}

export interface Fs {
  read(path: string): string;
  /**
   * The real path of `path` (symlinks resolved), so the `refRoot` check
   * compares real locations. Optional: without it that check is lexical.
   */
  realpath?(path: string): string;
  write(path: string, contents: string): void;
  exists(path: string): boolean;
  mkdirp(path: string): void;
  /** Delete one file. Only ever called for a path a previous run generated. */
  remove(path: string): void;
  join(...parts: string[]): string;
  /**
   * `git show <rev>:<path>` from the working directory, or `undefined` when git
   * has no such object. Only `lathe diff` uses it; optional so a test or a
   * library caller need not provide git.
   */
  gitShow?(rev: string, path: string): string | undefined;
  /**
   * Import a third-party plugin module named on the command line, resolved
   * from the working directory. Absent for an in-memory fs, which can then
   * run built-in plugins only.
   */
  importModule?(specifier: string): Promise<unknown>;
  /**
   * The ABSOLUTE path of `path` -- where a file outside this abstraction (the
   * remote-document cache, written by `lathe pull`'s code) must go so it lands
   * in the project, not in the process's working directory. Absent for an
   * in-memory fs, which then gets no cache.
   */
  resolve?(path: string): string
}

export interface RunResult {
  code: number;
  /** The report, or the `--json` document. */
  stdout: string;
  /** Errors and diagnostics in human mode. Always empty under `--json`. */
  stderr: string;
  /**
   * `diff --format github` only: the Markdown report, which the bin appends
   * to `$GITHUB_STEP_SUMMARY` when the runner provides one.
   */
  summary?: string | undefined;
  /**
   * Every spec document a generating run read -- the input plus any file it
   * `$ref`s -- so `--watch` regenerates on an edit to any of them.
   */
  documents?: string[] | undefined
}

export const HELP = `lathe - generate Pyreon clients from an OpenAPI 3.x spec

Usage
  lathe generate [spec]          read the spec, write the client
  lathe check    [spec]          generate in memory; exit 1 if anything is stale
  lathe pull     [url] [dest]    fetch a remote spec to the configured input path
  lathe diff <before> <after>    the client-contract diff between two specs or two
                                 api-surface.json files (git refs: main:openapi.yaml)
  lathe init     [spec]          set up pyreon.config.ts from an existing orval / hey-api /
                                 kubb / openapi-typescript setup or an openapi.* file
  lathe [spec]                   same as \`lathe generate [spec]\`

Options
  --target web|multiplatform     emit native modules and verify them (default: web)
  --out, --output <dir>          output directory (default: ./src/gen)
  --base-url <url>               override servers[0].url; must be absolute to reach native
  --plugins a,b                  ${ALL_PLUGINS.join(",")}
                                 (default: schemas,client,queries)
  --client ${ALL_CLIENTS.join("|")}    HTTP runtime (default: pyreon; only pyreon reaches native)
  --validator ${ALL_VALIDATORS.join("|")}         schema library (default: pyreon; both reach native)
  --config <file>                config file (default: nearest pyreon.config.* upward)
  --dry-run                      report what generate would write and remove; touch nothing
  --strict-native                exit 1 when a native module fails to lower, or an
                                 operation has a type native code does not
  --fail-on-breaking             exit 1 when the spec breaks the client contract;
                                 pair with generate, whose run causes the change
  --json                         machine-readable output (one shape; see the README)
  --watch, -w                    regenerate when a spec or the config changes
  --color, --no-color            force colour on or off (default: on for a TTY, off
                                 when NO_COLOR is set)
  --version, -v                  print the version
  --help, -h                     print this help

Diff options
  --format text|markdown|github|json
                                 markdown/github are PR-comment ready (breaking first);
                                 github also emits ::error / ::notice annotations
  --fail-on-breaking             exit 1 when any change is breaking

Init options
  --from orval|hey-api|kubb|openapi-typescript|spec
                                 migrate from this tool instead of detecting one
  --yes, -y                      ask nothing; take every default (for CI)
  --no-generate                  write the config, skip the first generate
  --out <dir>                    output directory for the generated client
  --dry-run                      report what would be written; write nothing

Pull options
  --header "Name: value"         send a request header (repeatable)
  --token <token>                send \`Authorization: Bearer <token>\`
                                 (default: $LATHE_TOKEN when set)
  --ref-origin <origin>          let referenced documents come from this origin
                                 too (repeatable; \`*\` = any public origin)

Paths in pyreon.config.* are relative to the config file; paths on the command
line are relative to the working directory.
`;

/** The one `--json` document every command produces. */
export interface JsonReport {
  /** `true` when the run succeeded, i.e. exited 0. */
  ok: boolean;
  command: Argv["command"];
  /** One entry per generated project; a single-project config yields one. */
  projects: JsonProject[];
  /** Present when the run failed before producing a project report. */
  error?: { message: string } | undefined;
  /** `diff` only: the classified contract changes. */
  diff?: ContractDiff | undefined;
}

export interface JsonProject {
  /** Project name, or `''` for a single-project config. */
  name: string;
  title: string;
  version: string;
  models: number;
  operations: number;
  target: "web" | "multiplatform";
  output: string;
  files: string[];
  wrote: number;
  removed: string[];
  stale: string[];
  dryRun: boolean;
  reach: Record<string, OperationReach>;
  notes: Array<IrNote & { severity: IrNoteSeverity }>;
  verify: ReturnType<typeof verifyNative>;
  changes: SurfaceChange[];
}

/**
 * Run a command.
 *
 * `check` never writes. It is the CI half: regenerate in memory, compare, and
 * fail when the committed output is stale — the same shape as this repo's
 * `gen-docs --check`, and for the same reason. Generated code that has drifted
 * from its spec is worse than absent code, because it still looks authoritative.
 *
 * NEVER throws for a user error: a bad flag, a missing spec, a refused
 * document and a config that cannot resolve all become exit code 1 with the
 * message on stderr -- or, under `--json`, a JSON document with `ok: false`,
 * so a script parsing stdout is never handed plain text.
 */
export async function run(
  argv: Argv,
  section: LatheSection | undefined,
  fs: Fs,
): Promise<RunResult> {
  const fail = (message: string, code = 1): RunResult => {
    if (argv.json) {
      const doc: JsonReport = {
        ok: false,
        command: argv.command,
        projects: [],
        error: { message },
      };
      return { code, stdout: `${JSON.stringify(doc, null, 2)}\n`, stderr: "" };
    }
    return { code, stdout: "", stderr: `${message}\n` };
  };
  if (argv.errors.length > 0) {
    return fail(
      `[Pyreon] lathe: ${argv.errors.join("\n  ")}\n  Run \`lathe --help\` for usage.`,
      2,
    );
  }
  if (argv.command === "help") return { code: 0, stdout: HELP, stderr: "" };
  if (argv.command === "diff") return runDiff(argv, fs, fail);
  if (argv.command === "init") {
    // `init` reads and writes the project around the config (package.json, the
    // old tool's files), so it runs through the bin, not this pure function.
    return fail(
      "[Pyreon] lathe: `init` runs through the `lathe` bin (`main`), not `run`.",
    );
  }
  let plugins: Array<PluginName | LathePlugin> | undefined;
  if (argv.plugins) {
    const loaded = await loadCliPlugins(argv.plugins, fs);
    if (typeof loaded === "string") return fail(`[Pyreon] lathe: ${loaded}\n  Run \`lathe --help\` for usage.`, 2);
    plugins = loaded;
  }
  try {
    return await runChecked(argv, section, fs, fail, plugins);
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/**
 * `--plugins`, resolved: built-in names as they are, every other entry
 * imported as a plugin module. Returns the error to report instead when one
 * cannot be loaded -- a typo of a built-in gets a did-you-mean, since that is
 * far likelier than a package of that name.
 */
async function loadCliPlugins(
  names: readonly string[],
  fs: Fs,
): Promise<Array<PluginName | LathePlugin> | string> {
  const out: Array<PluginName | LathePlugin> = [];
  // The loaders' own errors carry the prefix; `fail` adds it once more.
  const bare = (err: unknown): string =>
    (err instanceof Error ? err.message : String(err)).replace(/^\[Pyreon\] lathe: /, "");
  for (const name of names) {
    if ((ALL_PLUGINS as readonly string[]).includes(name)) {
      out.push(name as PluginName);
      continue;
    }
    const best = closest(name, ALL_PLUGINS);
    const unknown = `unknown plugin \`${name}\` — not a built-in${best ? ` (did you mean \`${best}\`?)` : ""}`;
    if (!fs.importModule) {
      return `${unknown}. Known: ${ALL_PLUGINS.join(", ")}.`;
    }
    let mod: unknown;
    try {
      mod = await fs.importModule(name);
    } catch (err) {
      return `${unknown}, and it could not be loaded as a plugin module: ${bare(err)}. A third-party plugin is a path (\`./my-plugin.ts\`) or a package name whose default export is made with \`definePlugin\`. Built-ins: ${ALL_PLUGINS.join(", ")}.`;
    }
    try {
      out.push(...pluginsFromModule(mod, name));
    } catch (err) {
      return bare(err);
    }
  }
  return out;
}

/**
 * `lathe diff <before> <after>`: never touches the filesystem beyond reading
 * the two inputs. Exit 0, or 1 on a breaking change under
 * `--fail-on-breaking`; an input that cannot be read is exit 2, so a CI step
 * can tell "the API broke" from "the step is misconfigured".
 */
function runDiff(
  argv: Argv,
  fs: Fs,
  fail: (message: string, code?: number) => RunResult,
): RunResult {
  const started = performance.now();
  let before: ContractSide;
  let after: ContractSide;
  try {
    before = readContractSide(
      readInput(argv.input as string, fs),
      argv.input as string,
    );
    after = readContractSide(
      readInput(argv.compare as string, fs),
      argv.compare as string,
    );
  } catch (err) {
    return fail((err as Error).message, 2);
  }
  const diff = contractDiff(before.surface, after.surface);
  const code = argv.failOnBreaking && diff.breaking > 0 ? 1 : 0;
  if (argv.format === "json") {
    const doc: JsonReport = {
      ok: code === 0,
      command: "diff",
      projects: [],
      diff,
    };
    return { code, stdout: `${JSON.stringify(doc, null, 2)}\n`, stderr: "" };
  }
  const format = argv.format ?? "text";
  // `github`: the annotations, then the Markdown body for a PR comment or the
  // job summary — one command produces everything the Action needs.
  if (format === "github") {
    const markdown = renderContractDiff(diff, "markdown");
    return {
      code,
      stdout: `${renderContractDiff(diff, "github")}${markdown}`,
      stderr: "",
      summary: markdown,
    };
  }
  // The human report is themed; `--format text` names it explicitly.
  if (format === "text") {
    return {
      code,
      stdout: renderDiffText(diff, {
        before: argv.input as string,
        after: argv.compare as string,
        failOnBreaking: argv.failOnBreaking,
        color: argv.color,
        elapsedMs: performance.now() - started,
      }),
      stderr: "",
    };
  }
  return { code, stdout: renderContractDiff(diff, format), stderr: "" };
}

/** A git revision: no leading `-`, only the characters refs and revision suffixes use. */
const GIT_REVISION = /^[\w@][\w@./~^{}+-]*$/;

/**
 * Read one diff input. A path that does not exist but looks like
 * `<rev>:<path>` is read from git (`main:openapi.yaml`, `HEAD~1:api/spec.yaml`)
 * — the base of a PR is the usual BEFORE, and it is not on disk.
 */
function readInput(spec: string, fs: Fs): string {
  if (fs.exists(spec)) return fs.read(spec);
  const rev = /^([^:]{2,}):(.+)$/.exec(spec);
  // The revision becomes a `git` argv element: one starting with `-` would be
  // parsed as an option (`--output=<file>` makes `git show` write a file), so
  // only the ref / revision-expression charset is accepted.
  if (rev && !GIT_REVISION.test(rev[1] as string)) {
    throw new Error(
      `[Pyreon] lathe diff: \`${rev[1]}\` is not a git revision. Use a branch, tag, commit or revision expression such as \`main\`, \`v1.2.0\` or \`HEAD~1\`.`,
    );
  }
  if (rev && fs.gitShow) {
    const text = fs.gitShow(rev[1] as string, rev[2] as string);
    if (text !== undefined) return text;
    throw new Error(
      `[Pyreon] lathe diff: \`${rev[2]}\` does not exist at git revision \`${rev[1]}\`.`,
    );
  }
  throw new Error(
    `[Pyreon] lathe diff: \`${spec}\` does not exist. Pass a spec, an api-surface.json, or \`<git-rev>:<path>\`.`,
  );
}

async function runChecked(
  argv: Argv,
  section: LatheSection | undefined,
  fs: Fs,
  fail: (message: string, code?: number) => RunResult,
  plugins: Array<PluginName | LathePlugin> | undefined,
): Promise<RunResult> {
  const started = performance.now();
  const merged: LatheSection = {
    ...section,
    ...(argv.input ? { input: argv.input } : {}),
    ...(argv.output ? { output: argv.output } : {}),
    ...(argv.target ? { target: argv.target } : {}),
    ...(plugins ? { plugins } : {}),
    ...(argv.client ? { client: argv.client } : {}),
    ...(argv.validator ? { validator: argv.validator } : {}),
    ...(argv.baseUrl ? { baseUrl: argv.baseUrl } : {}),
    ...(argv.strictNative ? { strictNative: true } : {}),
  };
  // A CLI-supplied `--out` / spec path cannot address one project among many,
  // so passing either alongside `projects` is refused rather than applied to
  // all of them (which would write every client to one directory).
  if (
    merged.projects &&
    merged.projects.length > 0 &&
    (argv.input || argv.output)
  ) {
    return fail(
      "[Pyreon] lathe: this config declares `lathe.projects`, so a CLI spec path or `--out` is ambiguous. Set them per project in the config.",
    );
  }

  const projects = resolveProjects(merged);
  // TWO PHASES: every project is generated before any is written. A spec that
  // is refused (Swagger 2, not a spec at all, unparseable) must leave EVERY
  // output tree untouched -- including the ones listed before it -- rather than
  // leaving a monorepo half-regenerated against a run that failed.
  const generated: Array<{
    config: ResolvedConfig;
    result: GenerateResult;
  }> = [];
  // The project's native compiler, resolved at most ONCE and only when a run
  // actually produced a native module. A `web` target has nothing for it to
  // verify, and importing it anyway cost every web run the module load of the
  // whole compiler (measured 0.25-0.5 s wall in isolation when installed).
  let native: ReturnType<typeof resolveNativeCompiler> | undefined;
  for (const config of projects) {
    if (!fs.exists(config.input)) {
      return fail(
        `[Pyreon] lathe: spec not found at ${config.input}${config.name ? ` (project \`${config.name}\`)` : ""}`,
      );
    }
    try {
      const text = fs.read(config.input);
      const remoteDocuments =
        config.remoteRefs === 'fetch'
          ? await fetchRemoteParts(text, config.input, (id) => fs.read(id), config.remoteHeaders, remoteCacheDir(fs), {
              refRoot: config.refRoot,
              realpath: realpathOf(fs),
              refOrigins: config.refOrigins,
            })
          : undefined;
      const result = await generateAsync(text, config, {
        location: config.input,
        readDocument: (id) => fs.read(id),
        realpath: realpathOf(fs),
        remoteDocuments,
      });
      // Formatted BEFORE the comparison below, so formatted output that was
      // committed is current rather than stale, and `check` agrees with it.
      generated.push({
        config,
        result: {
          ...result,
          files: await formatFiles(result.files, config.format),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Name WHICH spec in a multi-project run; the error itself cannot know.
      throw new Error(
        config.name
          ? `${message}\n  (project \`${config.name}\`, ${config.input})`
          : message,
        {
          cause: err,
        },
      );
    }
  }

  // `check` and `--dry-run` compute everything and write nothing.
  const writes = argv.command === "generate" && !argv.dryRun;
  const runs: RunOutcome[] = [];
  for (const { config, result: staticResult } of generated) {
    const needsNative = staticResult.files.some((f) =>
      f.path.endsWith(".native.tsx"),
    );
    // A `nativeAuth` project gets a compiler of its own, which checks the token read against its store.
    if (needsNative && !config.nativeAuth) native ??= resolveNativeCompiler();
    const compiler = !needsNative
      ? undefined
      : config.nativeAuth
        ? await resolveNativeCompiler({ nativeAuth: config.nativeAuth })
        : await native;
    const verify = verifyNative(
      staticResult.files,
      compiler?.transform,
      compiler?.compile,
      {
        warnings: missingStoreWarnings(fs, config, staticResult.files),
        project: nativeProject(fs, config, compiler?.app),
      },
    );
    // The static reach says what SHOULD lower; the verifier says what did.
    const moduleOps = new Map<string, string[]>();
    for (const [tag, ops] of byTag(staticResult.doc)) {
      moduleOps.set(`${tagFile(tag)}.native.tsx`, ops.map((o) => o.id));
    }
    const result = {
      ...staticResult,
      reach: reconcileReach(staticResult.reach, moduleOps, verify),
    };

    // Read the PREVIOUS surface before the write loop overwrites it. This is
    // the only moment both versions exist, and it is what turns "your spec
    // changed" into "your spec removed a field the app reads".
    const changes = compareSurface(fs, config.output, result.surface);

    // Read the previous manifest BEFORE the loop rewrites it, for the same
    // reason as the surface: afterwards only the new version exists.
    const manifestPath = fs.join(config.output, OUTPUT_MANIFEST);
    const orphans = orphanedPaths(
      fs.exists(manifestPath) ? fs.read(manifestPath) : undefined,
      result.files.map((f) => f.path),
    ).filter((p) => fs.exists(fs.join(config.output, p)));

    let wrote = 0;
    const stale: string[] = [];
    // WHICH paths changed, not just how many. The report used to mark every
    // file with a green `+` and then say "1 file(s) written" underneath —
    // fourteen lines that read as "created" for one file that actually moved.
    // On a spec edit the useful signal is exactly which outputs it moved.
    const changed = new Set<string>();
    const created = new Set<string>();
    for (const file of result.files) {
      const full = fs.join(config.output, file.path);
      const existed = fs.exists(full);
      const current = existed ? fs.read(full) : undefined;
      if (current === file.contents) continue;
      if (!existed) created.add(file.path);
      changed.add(file.path);
      if (!writes) {
        stale.push(file.path);
        continue;
      }
      fs.mkdirp(dirOf(full));
      fs.write(full, file.contents);
      wrote++;
    }
    // Files the previous run generated and this one does not -- a tag the spec
    // dropped, a plugin that was turned off. `check` reports them as stale;
    // `generate` removes them. Only paths the manifest lists are candidates,
    // so a hand-written file in the output directory is never touched.
    const removed: string[] = [];
    const orphaned: string[] = [];
    for (const orphan of orphans) {
      if (!writes) {
        stale.push(`${orphan} (orphaned: no longer generated)`);
        orphaned.push(orphan);
        continue;
      }
      fs.remove(fs.join(config.output, orphan));
      removed.push(orphan);
    }
    runs.push({
      config,
      result,
      verify,
      wrote,
      stale,
      changed,
      created,
      changes,
      removed,
      orphaned,
    });
  }

  return report(runs, argv, performance.now() - started);
}

interface RunOutcome {
  config: ResolvedConfig;
  result: GenerateResult;
  verify: ReturnType<typeof verifyNative>;
  wrote: number;
  stale: string[];
  /** Paths whose contents differ from what is on disk. */
  changed: Set<string>;
  /** The subset of `changed` that did not exist before — new, not updated. */
  created: Set<string>;
  /** Contract changes vs the committed surface. Empty on a first run. */
  changes: SurfaceChange[];
  /** Previously-generated files this run removed because it no longer emits them. */
  removed: string[];
  /** `check` / `--dry-run`: previously-generated files a write would remove. */
  orphaned: string[];
}

function report(runs: RunOutcome[], argv: Argv, elapsedMs: number): RunResult {
  const worst = (a: number, b: number): number => Math.max(a, b);
  const code = runs
    .map(({ config, result, verify, stale, changes }) =>
      exitCode(
        config.strictNative,
        verify,
        result.reach,
        stale,
        argv.command,
        argv.failOnBreaking,
        changes,
      ),
    )
    .reduce(worst, 0);
  if (argv.json) {
    // ONE shape whatever the project count. A single project used to be a flat
    // object and several were `{ projects: [...] }`, so every consumer had to
    // branch on a property that was not documented.
    const doc: JsonReport = {
      ok: code === 0,
      command: argv.command,
      projects: runs.map(
        ({ config, result, verify, wrote, stale, changes, removed }) => ({
          name: config.name,
          title: result.doc.title,
          version: result.doc.version,
          models: result.doc.models.length,
          operations: result.doc.operations.length,
          target: config.target,
          output: config.output,
          files: result.files.map((f) => f.path),
          wrote,
          removed,
          stale,
          dryRun: argv.dryRun,
          reach: Object.fromEntries(result.reach),
          // `severity` is derived from the code, and attached here so a JSON
          // consumer need not carry the code->severity table itself.
          notes: result.doc.notes.map((n) => ({
            ...n,
            severity: noteSeverity(n),
          })),
          verify,
          changes,
        }),
      ),
    };
    return { code, stdout: `${JSON.stringify(doc, null, 2)}\n`, stderr: '', documents: documentsOf(runs) }
  }

  const stdout = renderRun(
    runs.map(({ config, result, verify, wrote, stale, changed, created, changes, removed, orphaned }) => ({
      result,
      verify,
      stale,
      options: {
        target: config.target,
        output: config.output,
        input: config.input,
        wrote,
        changed,
        created,
        changes,
        removed,
        orphaned,
        name: config.name,
        plugins: config.plugins,
        requestedPlugins: config.requestedPlugins,
      },
    })),
    {
      command: argv.command === "check" ? "check" : "generate",
      dryRun: argv.dryRun,
      code,
      failOnBreaking: argv.failOnBreaking,
      strictNative: (i) => (runs[i] as RunOutcome).config.strictNative,
      color: argv.color,
      elapsedMs,
    },
  );
  return { code, stdout, stderr: '', documents: documentsOf(runs) }
}

/** The extensions an extensionless import resolves through, in the native compiler's order. */
const MODULE_EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/** The file `nativeAuth.bearer.from` names, the way an extensionless import resolves; `undefined` when none exists. */
function storeModule(fs: Fs, from: string): string | undefined {
  return MODULE_EXTENSIONS.map((ext) => `${from}${ext}`).find((p) => /\.[cm]?[jt]sx?$/.test(p) && fs.exists(p));
}

/**
 * One fatal warning per native module when the store `nativeAuth` names does
 * not exist: every module imports it, so none builds.
 */
function missingStoreWarnings(
  fs: Fs,
  config: ResolvedConfig,
  files: readonly { path: string }[],
): ReadonlyMap<string, readonly string[]> | undefined {
  const auth = config.nativeAuth;
  if (!auth || storeModule(fs, auth.from) !== undefined) return undefined;
  const out = new Map<string, string[]>();
  const warning = `lathe: \`nativeAuth.bearer.from\` \`${auth.from}\` does not exist (tried ${MODULE_EXTENSIONS.filter(Boolean).join(", ")}), so the store this module imports is missing and the module does NOT compile.`;
  for (const f of files) if (f.path.endsWith(".native.tsx")) out.set(f.path, [...(out.get(f.path) ?? []), warning]);

  return out;
}

/**
 * The app the native modules are verified in, when they import its code: the
 * `nativeAuth` store, compiled with them so the token closure resolves. Needs
 * an fs that resolves absolute paths and a compiler with cross-file builds;
 * without either the modules are verified one at a time, as before.
 */
function nativeProject(
  fs: Fs,
  config: ResolvedConfig,
  app: Pick<NativeProject<unknown>, "createModuleIndex" | "transform"> | undefined,
): NativeProject<unknown> | undefined {
  const auth = config.nativeAuth;
  const { resolve } = fs;
  if (!auth || !app || !resolve) return undefined;
  const found = storeModule(fs, auth.from);
  const readFile = (path: string): string | undefined => {
    try {
      return fs.exists(path) ? fs.read(path) : undefined;
    } catch {
      return undefined;
    }
  };

  return {
    outputDir: resolve.call(fs, config.output),
    companions: found ? [{ path: resolve.call(fs, found), contents: fs.read(found) }] : [],
    ...app,
    readFile,
  };
}

/** `lathe pull`'s cache directory, when there is a `node_modules` to hold it. */
function remoteCacheDir(fs: Fs): string | undefined {
  return fs.resolve && fs.exists('node_modules') ? fs.resolve(fs.join('node_modules', '.cache', 'lathe')) : undefined
}

function documentsOf(runs: ReadonlyArray<{ result: { documents: readonly string[] } }>): string[] {
  return [...new Set(runs.flatMap((r) => r.result.documents))]
}

function exitCode(
  strictNative: boolean,
  verify: ReturnType<typeof verifyNative>,
  reach: ReadonlyMap<string, OperationReach>,
  stale: string[],
  command: Argv["command"],
  failOnBreaking: boolean,
  changes: readonly SurfaceChange[],
): number {
  if (command === "check" && stale.length > 0) return 1;
  // Opt-in, and deliberately so: on a feature branch the spec is SUPPOSED to
  // move, and a gate that fires there gets disabled rather than heeded. In CI
  // on a release branch it is exactly the signal you want.
  if (failOnBreaking && changes.some((c) => c.severity === "breaking"))
    return 1;
  if (!strictNative) return 0;
  // `--strict-native` means the app intends to ship native. A SKIPPED
  // verification must fail there too: "we could not check" is not "it is fine",
  // and treating it as a pass is exactly the dead-gate shape this repo bans.
  //
  // An operation that is not in the native files because of a type counts too: the files that are there may all be
  // fine. `hook: false` on it says that the web is enough.
  return worstVerdict(verify) === "lowers" && !lacksNativeType(reach) ? 0 : 1;
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "." : path.slice(0, i);
}

/** The committed surface from the last run, diffed against this one. */
function compareSurface(
  fs: Fs,
  output: string,
  now: ApiSurface,
): SurfaceChange[] {
  const path = fs.join(output, "api-surface.json");
  return diffCommittedSurface(fs.exists(path) ? fs.read(path) : undefined, now);
}

/** `fs.realpath`, bound -- or `undefined` for an fs without one. */
function realpathOf(fs: Fs): ((path: string) => string) | undefined {
  const { realpath } = fs;
  return realpath ? (p) => realpath.call(fs, p) : undefined;
}
