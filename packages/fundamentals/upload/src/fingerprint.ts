/**
 * What identifies a file across page loads: name, size, type and last-modified time. Two different files with all four equal
 * would share a state, which is why the saved state is also checked by the server (an unknown upload id starts over).
 *
 * @example fingerprint({ name: 'a.mp4', size: 10, type: 'video/mp4', file: new File([], 'a.mp4', { lastModified: 5 }) }) // => 'a.mp4|10|video/mp4|5'
 */
export function fingerprint(file: { name: string; size: number; type: string; file: Blob }): string {
  return `${file.name}|${file.size}|${file.type}|${(file.file as File).lastModified ?? ''}`
}
