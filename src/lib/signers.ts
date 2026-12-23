// Who would lose signing ability if a member is removed? A member is the "sole signer" of a project when
// they hold the only grant on that project's active key.
import type { Grant, Project } from '@/api/types'

export type SoleSigner = { project: Project; otherSigners: number }

export function soleSignerProjects(userId: string, projects: Project[], grantsByProject: Record<string, Grant[] | undefined>): Project[] {
  const out: Project[] = []
  for (const p of projects) {
    const gs = (grantsByProject[p.id] ?? []).filter((g) => g.kid === p.active_kid)
    if (gs.length === 1 && gs[0]!.user_id === userId) out.push(p)
  }
  return out
}

export function removeWarning(userEmail: string, sole: Project[]): string {
  if (!sole.length) return `Remove ${userEmail} from this organization? Their grants on all projects are deleted too.`
  const names = sole.map((p) => p.name).join(', ')
  return `${userEmail} is the ONLY signer of: ${names}. Removing them deletes their grants; nobody will be able to publish to those projects until the key is rotated. Remove anyway?`
}
