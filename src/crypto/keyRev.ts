import { sha256 } from '@noble/hashes/sha2.js'
import type { UserKeyBlob } from './keys'
import { hex, utf8 } from './util'

/** Names one version of the encrypted user key; the server puts the same value in /me (model.User.keyRev). */
export function keyRev(b: UserKeyBlob): string {
  return hex(sha256(utf8(`${b.pub}.${b.nonce}.${b.priv_enc}.${b.recovery_priv_enc ?? ''}`)).slice(0, 8))
}
