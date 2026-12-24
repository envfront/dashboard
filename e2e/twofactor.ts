// Two-factor authentication in a real browser: every way to turn it on, to sign in with it, and to confirm again.
// Chromium's virtual authenticator stands in for a phone or a security key. See README.md.
import { chromium, type CDPSession, type Page } from 'playwright'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'

const BASE = process.env.DASH_URL ?? 'http://localhost:44665'
const S = process.env.SHOT_DIR ?? '.'
const API_LOG = process.env.E2E_API_LOG
const DARK = process.env.E2E_DARK === '1'
const PHONE = process.env.E2E_PHONE === '1'
const email = `2fa-${Date.now()}@example.com`
const PASS = 'login-password-123'
const KEYPASS = 'key-passphrase-abc-123'
const log = (...a: unknown[]) => console.log('[step]', ...a)
const errs: string[] = []

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: PHONE ? { width: 390, height: 844 } : { width: 1280, height: 860 }, colorScheme: DARK ? 'dark' : 'light' })
const page = await context.newPage()
// a refused request (401, 403) is part of this test; anything else in the console is not
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errs.push('console: ' + m.text())
})
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
const shot = (n: string) => page.screenshot({ path: `${S}/pw/2fa-${n}.png`, fullPage: true, animations: 'disabled' })
const settle = () => page.waitForLoadState('networkidle')
const expect = (ok: unknown, what: string) => {
  if (!ok) throw new Error(what)
}

/** RFC 6238 with SHA-1, 30 s, 6 digits; each code works once, so a second one within 30 s has to be the next. */
let lastStep = 0
async function totp(secret: string): Promise<string> {
  const now = () => Math.floor(Date.now() / 30000)
  const step = Math.max(now(), lastStep + 1)
  while (step > now() + 1) await Bun.sleep(1000) // the server accepts one step ahead
  lastStep = step
  const bits = [...secret.replace(/\s/g, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', key).update(msg).digest()
  return String((h.readUInt32BE(h[19]! & 15) & 0x7fffffff) % 1e6).padStart(6, '0')
}

/** The newest six-digit code the api mailed to this address (ENVFRONT_MAIL_URL=log://). */
async function mailed(what: string, not = ''): Promise<string> {
  expect(API_LOG, `the api asks for a code sent by mail: set E2E_API_LOG`)
  for (let i = 0; i < 30; i++) {
    const hits = readFileSync(API_LOG!, 'utf8').split('\n').filter((l) => l.includes(email) && l.includes(what))
    const m = hits.length ? new RegExp(`(\\d{6}) is your envfront ${what}`).exec(hits[hits.length - 1]!) : null
    if (m && m[1] !== not) return m[1]!
    await Bun.sleep(500)
  }
  throw new Error(`no mail "${what}" for ${email}`)
}

let cdp: CDPSession
let authenticator = ''
/** A phone with a fingerprint: keeps passkeys itself and always says yes, unless silenced. */
async function plugIn(p: Page) {
  cdp = await context.newCDPSession(p)
  await cdp.send('WebAuthn.enable')
  const r = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  authenticator = r.authenticatorId
}
/** While silent it leaves the request behind the email field open, as a person who has not picked anything does. */
const answers = (yes: boolean) => cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId: authenticator, enabled: yes })

const logout = async () => {
  await answers(false)
  await page.locator('[data-account-open]').click()
  await page.locator('[data-logout]').click()
  await page.waitForURL(/\/login/)
  await settle()
}
const password = async () => {
  await page.goto(BASE + '/login')
  await settle()
  await page.getByLabel('Email').fill(email)
  await page.locator('input[type=password]').fill(PASS)
  await page.locator('[data-login-submit]').click()
}
const inside = () => page.locator('[data-account-open]').waitFor({ timeout: 15000 })
const method = async (m: string) => {
  await page.locator('[data-prove]').waitFor({ timeout: 15000 })
  if ((await page.locator('[data-prove]').getAttribute('data-prove')) !== m) await page.locator(`[data-prove-with="${m}"]`).click()
}
const confirmDialog = () => page.locator('[data-confirm-ok]').click()
const security = async (state: 'on' | 'off') => {
  await page.goto(BASE + '/me/security')
  await page.locator(`[data-security="${state}"]`).waitFor({ timeout: 15000 })
}
const me = () => page.evaluate(async () => (await fetch('/v1/me', { credentials: 'include' })).json())
const saveCodes = async (name: string): Promise<string[]> => {
  await page.locator('[data-recovery-codes]').waitFor({ timeout: 15000 })
  const codes = (await page.locator('[data-recovery-codes] pre').innerText()).trim().split(/\s+/)
  expect(codes.length === 10 && codes.every((c) => /^([a-z2-7]{4}-){3}[a-z2-7]{4}$/.test(c)), `recovery codes: ${codes.length}`)
  await shot(name)
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('[data-codes-download]').click()])
  const saved = readFileSync(await file.path(), 'utf8')
  expect(codes.every((c) => saved.includes(c)), 'the downloaded file lacks codes')
  await page.locator('[data-codes-saved]').check()
  await page.locator('[data-codes-done]').click()
  return codes
}
/** The next matching call is refused as the api does 15 minutes after the last proof; the answer to the question is real. */
const goStale = (path: RegExp, verb: string) => {
  let refused = false
  return page.route(path, (route) => {
    if (refused || route.request().method() !== verb) return route.fallback()
    refused = true
    return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":{"code":"reauth_required","message":"confirm that it is you"}}' })
  })
}

try {
  // 1 an account with a user key
  await plugIn(page)
  await answers(false)
  await page.goto(BASE + '/signup')
  await settle()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.locator('[data-signup-step="code"], [data-signup-step="details"]').waitFor({ timeout: 15000 })
  const verifies = (await page.locator('[data-signup-step="code"]').count()) > 0
  if (verifies) await page.locator('[data-signup-code]').fill(await mailed('sign-up code'))
  await page.locator('[data-signup-step="details"]').waitFor({ timeout: 15000 })
  await page.getByLabel('Name').fill('Two Factor')
  await page.locator('input[type=password]').fill(PASS)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.waitForURL(/\/me\/key/, { timeout: 15000 })
  await page.getByLabel('Key passphrase').fill(KEYPASS)
  await page.getByLabel('Confirm passphrase').fill(KEYPASS)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox').waitFor({ timeout: 60000 })
  const recoveryKey = (await page.locator('code, pre').first().innerText()).trim()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create key' }).click()
  await page.getByText('Unlocked (in memory)').waitFor({ timeout: 60000 })
  const org = (await me()).orgs[0].slug as string
  log('account and user key', email)

  // 2 log in again with the password alone, then turn it on: a passkey first
  await logout()
  await shot('01-login')
  await password()
  await inside()
  await page.goto(BASE + '/me')
  await page.locator('[data-security-link]').waitFor()
  await shot('02-account')
  await security('off')
  await shot('03-security-off')
  await page.locator('[data-add-passkey]').click()
  if (verifies) {
    await page.locator('[data-mail-code-input]').waitFor()
    await shot('04-mail-code')
    await page.locator('[data-mail-code-input]').fill('000000')
    await page.locator('[data-mail-code] [data-errorbox]').waitFor()
    await page.locator('[data-mail-code-input]').fill(await mailed('confirmation code'))
  }
  await page.locator('[data-create-passkey]').waitFor()
  await shot('05-new-passkey')
  await answers(true)
  await page.locator('[data-create-passkey]').click()
  let codes = await saveCodes('06-recovery-codes')
  await page.locator('[data-security="on"] [data-passkey]').waitFor()
  await page.locator('[data-codes-left="10"]').waitFor()
  expect((await me()).user.two_factor === true, 'two_factor is not on in /me')
  log('passkey added, ten recovery codes')

  // 3 name it, and add an authenticator app
  await page.locator('[data-passkey-rename]').click()
  await page.locator('[data-passkey-name]').fill('Test phone')
  await page.locator('[data-passkey-name]').press('Enter')
  await page.getByText('Test phone').waitFor()
  await page.locator('[data-add-totp]').click()
  await page.locator('[data-qr]').waitFor()
  await shot('07-new-totp')
  const secret = (await page.locator('[data-totp-secret]').getAttribute('data-copy-value')) ?? (await page.locator('[data-totp-secret]').innerText())
  await page.locator('[data-totp-code]').fill(await totp(secret))
  await page.locator('[data-totp-remove]').waitFor({ timeout: 15000 })
  log('authenticator app set up')
  // the recovery key counts only once its owner says so, and shows it
  await page.locator('[data-recovery-key="unused"]').waitFor()
  await shot('08-security-on')
  await page.locator('[data-recovery-key-accept]').click()
  await page.locator('[data-prove-input]').fill('AAAA-'.repeat(7) + 'AAAA')
  await page.locator('[data-prove-submit]').click()
  await page.getByText('This recovery key does not open your key.').waitFor()
  await shot('08-accept-recovery-key')
  await page.locator('[data-prove-input]').fill(recoveryKey)
  await page.locator('[data-prove-submit]').click()
  await page.locator('[data-recovery-key="accepted"]').waitFor({ timeout: 15000 })
  log('recovery key accepted as a second step')

  // 4 every way to sign in
  await logout()
  await password()
  await method('passkey')
  await shot('09-verify-passkey')
  await answers(true)
  await page.locator('[data-prove-submit]').click()
  await inside()
  log('password + passkey')

  await logout()
  await password()
  await method('totp')
  await shot('10-verify-totp')
  await page.locator('[data-prove-input]').fill('000000')
  await page.locator('[data-prove] [data-errorbox]').waitFor()
  await page.locator('[data-prove-input]').fill(await totp(secret))
  await inside()
  log('password + code; a wrong code is refused')

  await logout()
  await page.goto(BASE + '/login?next=' + encodeURIComponent('/me/tokens'))
  await settle()
  await answers(true)
  await page.locator('[data-login-passkey]').click()
  await page.waitForURL(/\/me\/tokens$/, { timeout: 15000 })
  log('passkey alone, and on to the page that was asked for')

  await logout()
  await password()
  await method('recovery')
  await page.locator('[data-prove-input]').fill(codes[0]!.toUpperCase().replace(/-/g, ' '))
  await page.locator('[data-prove-submit]').click()
  await inside()
  await logout()
  await password()
  await method('recovery')
  await page.locator('[data-prove-input]').fill(codes[0]!)
  await page.locator('[data-prove-submit]').click()
  await page.locator('[data-prove] [data-errorbox]').waitFor()
  log('password + recovery code, once')

  await method('key')
  await shot('11-verify-key')
  await page.locator('[data-prove-input]').fill(recoveryKey)
  await page.locator('[data-prove-submit]').click()
  await inside()
  log('password + recovery key of the user key')

  // 5 an old session is asked again, and the action then goes through
  await security('on')
  await page.locator('[data-codes-left="9"]').waitFor()
  await goStale(/\/v1\/me\/recovery-codes$/, 'POST')
  await page.locator('[data-new-codes]').click()
  await confirmDialog()
  await page.locator('[data-reauth] [data-prove]').waitFor()
  await shot('12-reauth')
  await answers(true)
  await page.locator('[data-reauth] [data-prove-submit]').click()
  codes = await saveCodes('13-new-codes')
  await page.locator('[data-codes-left="10"]').waitFor()
  log('confirmed again, then new recovery codes')

  await page.locator('[data-recovery-key-drop]').click()
  await confirmDialog()
  await page.locator('[data-recovery-key="unused"]').waitFor()
  log('recovery key taken back')

  // 6 the encrypted user key: asked for once, then kept in this browser
  let downloads = 0
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().endsWith('/v1/me/user-key')) downloads++
  })
  for (const _ of [1, 2]) {
    await page.goto(BASE + '/me/key')
    await page.locator('[data-key-unlock]').click()
    await page.locator('[data-unlock] input[type=password]').fill(KEYPASS)
    await page.locator('[data-unlock] button[type=submit]').click()
    await page.getByText('Unlocked (in memory)').waitFor({ timeout: 60000 })
  }
  expect(downloads === 1, `the user key was downloaded ${downloads} times, want 1`)
  log('user key downloaded once for two unlocks')

  // 7 an organization that requires it
  await page.goto(`${BASE}/o/${org}/settings`)
  await page.locator('[data-org-2fa="optional"]').waitFor()
  await page.locator('[data-org-2fa-toggle]').click()
  await confirmDialog()
  await page.locator('[data-org-2fa="required"]').waitFor()
  await shot('14-org-required')
  await page.goto(`${BASE}/o/${org}/members`)
  await page.locator(`[data-member="${email}"]`).waitFor()
  await shot('15-members')

  // 8 off again, one factor after the other
  await security('on')
  await page.locator('[data-totp-remove]').click()
  await confirmDialog()
  await page.locator('[data-totp-remove]').waitFor({ state: 'detached' })
  await page.locator('[data-passkey-remove]').click()
  await shot('16-remove-last')
  await confirmDialog()
  await page.locator('[data-security="off"]').waitFor()
  await page.goto(`${BASE}/o/${org}`)
  await page.locator('[data-org-locked]').waitFor()
  await shot('17-org-locked')
  log('removing the last factor turns it off, and the organization that requires it closes')

  // 9 the passkey that was removed is refused in words
  await logout()
  await answers(true)
  await page.locator('[data-login-passkey]').click()
  await page.getByText(/This passkey was removed/).waitFor({ timeout: 15000 })
  await shot('18-removed-passkey')
  await answers(false)
  await password()
  await inside()
  log('a removed passkey is refused; the password alone works again')

  if (errs.length) throw new Error('browser errors:\n' + errs.join('\n'))
  console.log('OK')
  await browser.close()
} catch (e) {
  console.error('FAIL', e)
  await shot('99-fail').catch(() => {})
  if (errs.length) console.error('browser errors:\n' + errs.join('\n'))
  await browser.close()
  process.exit(1)
}
