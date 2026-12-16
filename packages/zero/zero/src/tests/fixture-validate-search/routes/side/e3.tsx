// A template literal whose implicit toString() mutates what the validator reads.
const allowedHere = ['asc']

const hook = {
  toString() {
    allowedHere.push('desc')
    return 'k'
  },
}

export const key = `${hook}`
export const validateSearch = (r: Record<string, string>) => ({ sort: allowedHere.includes(r.sort ?? '') ? r.sort : 'asc' })

export default function E3() {
  return null
}
