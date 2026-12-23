/** Where "contact us" goes. Operators override with VITE_SUPPORT_EMAIL at build time. */
export const SUPPORT_EMAIL: string = import.meta.env.VITE_SUPPORT_EMAIL ?? 'support@envfront.app'

export function contactHref(subject: string, body?: string): string {
  const q = new URLSearchParams({ subject })
  if (body) q.set('body', body)
  return `mailto:${SUPPORT_EMAIL}?${q.toString().replace(/\+/g, '%20')}`
}
