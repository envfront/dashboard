/** "ed25519:OFz9…yP1P8": keeps both ends, which is what you compare by eye for keys, hashes and ids. */
export function truncateMiddle(s: string, max = 24): string {
  if (s.length <= max) return s
  const keep = Math.max(2, max - 1)
  const head = Math.ceil(keep / 2)
  const tail = Math.floor(keep / 2)
  return s.slice(0, head) + '…' + s.slice(s.length - tail)
}

export function truncateEnd(s: string, max = 40): string {
  return s.length <= max ? s : s.slice(0, Math.max(1, max - 1)) + '…'
}
