/** What the printed command needs: the version this run goes to, and what the user typed. */
export interface UpgradeCommand {
  target: string
  exact?: boolean | undefined
}

export const RAISED_ALREADY = 'https://pyreon.dev/docs/upgrading-to-v1#the-versions-are-raised-already'

/**
 * The one place that writes a `pyreon upgrade --write` command for the user to copy. It names the CLI, since the one of an
 * old project does not have the codemods, and the target, since without `--to` the highest version in the project is taken:
 * the old one, once the old versions are back.
 */
export function upgradeCommand({ target, exact }: UpgradeCommand): string {
  // `latest` is the newest release. The CLI of a release candidate has the version of the candidate.
  const cli = target.includes('-') ? target : 'latest'

  return `npx @pyreon/cli@${cli} upgrade --to ${target}${exact === true ? ' --exact' : ''} --write`
}
