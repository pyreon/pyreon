/** `pyreon upgrade` cannot do its work here, so it ends before it writes anything: no source, and no version. */
export class UpgradeStopped extends Error {}
