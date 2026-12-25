// The one rule for which posted fields are secrets by NAME: the ones an action
// declares (`defineAction(…, { secrets })`) and the ones that read like one
// (`looksLikeSecret`). Fields that are secrets by their TYPE are found in the
// page itself, see `echo-fields.ts`; what happens to the VALUES of all of them
// is in `action-secrets.ts` and `action-answer.ts`.

/**
 * A field name without its spelling: `members[0][password]`, `members.0.password`
 * and `members[].password` are all `members.password`. Positions are dropped, so
 * a declaration covers every row. Never throws: posted names can be anything.
 */
export function plainName(name: string): string {
  return nameParts(name).join('.')
}

export function nameParts(name: string): string[] {
  return name.split(/[.[\]]+/).filter((part) => part !== '' && !/^\d+$/.test(part))
}

/** `a`, `a.b`, `a[b]`, `a[0].b`, `a[]`: dots or brackets, nothing empty except `[]`. */
const FIELD_NAME = /^[^.[\]]+(?:\.[^.[\]]+|\[[^.[\]]*\])*$/

/** Could `name` be the name of a posted field? Quotes, `*` and outer spaces are typing mistakes here. */
function isFieldName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    FIELD_NAME.test(name) &&
    !/["'`*]/.test(name) &&
    name.split(/[.[\]]/).every((part) => part === part.trim()) &&
    plainName(name) !== ''
  )
}

/** The declared names, checked and normalized. Throws on a declaration that could protect nothing. */
export function normalizeSecrets(id: string, secrets: unknown): readonly string[] {
  if (secrets === undefined) return []
  if (!Array.isArray(secrets)) {
    throw new Error(
      `[Pyreon] defineAction() for ${id}: \`secrets\` must be an array of field names, ` +
        "for example `defineAction(handler, { secrets: ['password'] })`.",
    )
  }
  const bad = secrets.find((name) => !isFieldName(name)) as unknown
  if (bad !== undefined || secrets.includes(undefined)) {
    throw new Error(
      `[Pyreon] defineAction() for ${id}: ${JSON.stringify(bad) ?? 'undefined'} in \`secrets\` is not a field name, so it would protect ` +
        "nothing. Write the name the field is posted under: 'password', 'account.password' or 'account[password]'. " +
        "For a field in every row of a list leave the position out: 'members.password'.",
    )
  }

  return secrets.map((name: string) => plainName(name))
}

/** The declared secret that covers `name` (itself, or anything nested under it), or `undefined`. */
export function coveringSecret(secrets: readonly string[], name: string): string | undefined {
  if (secrets.length === 0) return undefined
  const asked = plainName(name)

  return secrets.find((secret) => asked === secret || asked.startsWith(`${secret}.`))
}

/** Whole words of a name that mean a secret; `tokenizer` and `hotpot` hold one by chance. */
const SECRET_WORD =
  / (?:pass|pwd|mdp|t?otp|mfa|cvc|cvv|csc|(?:new|old|user|card|current|confirm)?pin(?:code)?) |token |(?:access|refresh|auth|session|csrf|api|private|secret) ?(?:tokens|keys?) |(?:recovery|backup) ?codes? |secret(?!ar)|heslo|haslo|senha|wachtwoord|contrasena|cc ?(?:number|num|nr|no) /

/** Parts long enough to count anywhere, also written in two words (`pass_word`, `card-number`). */
const SECRET_PART = /passw(?:or[dt]|d)|passcode|passphrase|kennwort|motdepasse|cardn(?:umber|um|r|o$)|creditcard$/

/**
 * A longer name is not read but taken for a secret: no form has one, and what
 * reading a name costs must not depend on what was posted.
 */
export const SECRET_NAME_LIMIT = 200

/**
 * Does `name` read like a secret? In any case, with words before and after it
 * (`newPassword`, `password_confirm`), in English and a few other languages.
 * Such a field is protected like a declared one: one too many costs the visitor
 * some typing, one too few is a leak. The names nobody can guess are declared
 * in `secrets`, or caught by the type of their input (`echo-fields.ts`).
 */
export function looksLikeSecret(name: string): boolean {
  if (name.length > SECRET_NAME_LIMIT) return true
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replaceAll('ł', 'l')
    .split(/[^a-z]+/)
    .filter((word) => word !== '')

  return SECRET_WORD.test(` ${words.join(' ')} `) || SECRET_PART.test(words.join(''))
}

/** Must the value posted under `name` stay on the server: declared, or named like a secret? */
export function isSecretField(secrets: readonly string[], name: string): boolean {
  return coveringSecret(secrets, name) !== undefined || looksLikeSecret(name)
}
