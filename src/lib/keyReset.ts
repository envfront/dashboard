import type { KeyResetProject } from '@/api/types'

export const RESET_PHRASE = 'reset my key'

/** Splits the impact list into "ask a signer to re-grant" and "rotate the project key (you were the only signer)". */
export function splitImpact(projects: KeyResetProject[]): { regrant: KeyResetProject[]; rotate: KeyResetProject[] } {
  const rotate = projects.filter((p) => p.needs_rotation)
  const regrant = projects.filter((p) => !p.needs_rotation)
  return { regrant, rotate }
}

/** One-line consequence for a project. */
export function impactLine(p: KeyResetProject): string {
  if (p.needs_rotation) return 'you are the only signer of the active key: nobody can publish until you rotate the project key'
  return `${p.remaining_signers} other signer${p.remaining_signers === 1 ? '' : 's'} can re-grant you`
}

/** The typed confirmation, compared loosely (case, surrounding whitespace). */
export function phraseOK(input: string): boolean {
  return input.trim().toLowerCase() === RESET_PHRASE
}
