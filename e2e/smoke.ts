import { chromium } from 'playwright'
import { createHmac } from 'node:crypto'
const BASE = process.env.DASH_URL ?? 'http://localhost:44665'
const CDN = process.env.CDN_URL ?? 'http://localhost:45089'
const S = process.env.SHOT_DIR ?? '.'
const HOOK_HOST = process.env.E2E_HOOK_HOST ?? '127.0.0.1' // host.docker.internal when cmd/worker runs in Docker
const WEBHOOK = process.env.E2E_WEBHOOK !== '0'
const M3 = process.env.E2E_M3 !== '0' // M3 server features: invites, usage, audit export, billing, sso
const INVITE = M3 && process.env.E2E_INVITE !== '0'
const PLAN_BUMP = process.env.E2E_PLAN_BUMP !== '0' // bump the org to plan "team" so the invite flow runs: via the dev endpoint when ENVFRONT_DEV_PLAN_SWITCH is on, else mongosh when E2E_PLAN_BUMP=1
const MONGO_DB = process.env.E2E_MONGO_DB ?? 'envfront'
const MONGO_URI = process.env.E2E_MONGO_URI ?? 'mongodb://localhost:27017'
const API_LOG = process.env.E2E_API_LOG // api log file (ENVFRONT_MAIL_URL=log://): enables the password-reset-by-mail step
const warnings: string[] = []
const email = `dash-${Date.now()}@example.com`
let PASS = 'login-password-123'
const PASS2 = 'login-password-changed-456'
const PASS3 = 'login-password-reset-789'
let KEYPASS = 'key-passphrase-abc-123'
const KEYPASS2 = 'key-passphrase-changed-456'
const KEYPASS3 = 'key-passphrase-recovered-789'
const KEYPASS4 = 'key-passphrase-after-reset-000'
const log = (...a: any[]) => console.log('[step]', ...a)
const errs: string[] = []
const browser = await chromium.launch({ headless: true })
const page = await browser.newPage()
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
page.on('dialog', (d) => { log('dialog:', d.message()); void d.accept() })
const shot = (n: string) => page.screenshot({ path: `${S}/pw/${n}.png`, fullPage: true })
// custom <Select> (components/select.tsx): trigger button carries data-value, options data-option
const pick = async (trigger: import('playwright').Locator, value: string) => {
  await trigger.click()
  await page.locator(`[data-select-list] [data-option="${value}"]`).click()
}
const picked = (trigger: import('playwright').Locator) => trigger.getAttribute('data-value')
// styled confirm (components/confirm.tsx) replaced window.confirm: accept it when it shows up
const confirmOk = async () => { const ok = page.locator('[data-confirm-ok]'); try { await ok.waitFor({ timeout: 3000 }); await ok.click(); log('confirmed:', 'dialog') } catch { /* no confirm for this action */ } }
const unlockIfAsked = async () => {
  // the unlock form carries data-unlock (a dialog titled "… key passphrase" would also match getByLabel)
  const modal = page.locator('[data-unlock] input[type=password]')
  try { await modal.waitFor({ state: 'visible', timeout: 5000 }) } catch { return false }
  await modal.fill(KEYPASS)
  await page.locator('[data-unlock] button[type=submit]').click()
  await modal.waitFor({ state: 'hidden', timeout: 30000 })
  return true
}
// Sign-up: email → (code from the api log when the api verifies addresses) → name + password.
async function signUp(p: typeof page, addr: string, name: string) {
  await p.getByLabel('Email').fill(addr)
  await p.getByRole('button', { name: 'Continue' }).click()
  await p.locator('[data-signup-step="code"], [data-signup-step="details"]').waitFor({ timeout: 15000 })
  if (await p.locator('[data-signup-step="code"]').count()) {
    if (p === page) await shot('00-signup-code')
    if (!API_LOG) throw new Error('the api asks for a sign-up code: set E2E_API_LOG (ENVFRONT_MAIL_URL=log://) or run it with ENVFRONT_EMAIL_VERIFICATION=false')
    const { readFileSync } = await import('node:fs')
    let code = ''
    for (let i = 0; i < 20 && !code; i++) {
      const lines = readFileSync(API_LOG, 'utf8').split('\n').filter((l) => l.includes(addr) && l.includes('is your envfront sign-up code'))
      const m = lines.length ? /(\d{6}) is your envfront sign-up code/.exec(lines[lines.length - 1]) : null
      if (m) code = m[1]; else await p.waitForTimeout(500)
    }
    if (!code) throw new Error('no sign-up code for ' + addr + ' in ' + API_LOG)
    await p.locator('[data-signup-code]').fill(code) // six digits submit by themselves
  }
  await p.locator('[data-signup-step="details"]').waitFor({ timeout: 15000 })
  if (p === page) await shot('00-signup-details')
  await p.getByLabel('Name').fill(name)
  await p.locator('input[type=password]').fill(PASS)
  await p.getByRole('button', { name: 'Create account' }).click()
}
try {
  // 1 signup
  await page.goto(BASE + '/signup'); await page.waitForLoadState('networkidle')
  await signUp(page, email, 'Dash E2E')
  await page.waitForURL(/\/me\/key/, { timeout: 15000 }); await page.waitForLoadState('networkidle')
  log('signup ok', email); await shot('01-home')
  // signed in already: the landing's button (/signup) and /login lead into the app, never back to a form
  for (const [from, to] of [['/signup', '/'], ['/login', '/'], ['/login?next=%2Fme%2Ftokens', '/me/tokens']] as const) {
    await page.goto(BASE + from); await page.waitForLoadState('networkidle')
    const at = new URL(page.url()).pathname
    if (at !== to && !(to === '/' && at.startsWith('/o/'))) throw new Error(`signed in, ${from} shows ${at}, want ${to}`)
    if (await page.locator('[data-signup-step], [data-login-submit]').count()) throw new Error(`signed in, ${from} still shows a form`)
  }
  log('auth pages skipped when signed in')
  const me = await page.evaluate(async () => (await fetch('/v1/me', { credentials: 'include' })).json())
  const org = me.orgs[0].id; const orgSlug = me.orgs[0].slug; log('org', org, orgSlug)
  // 2 key setup
  await page.goto(BASE + '/me/key'); await page.waitForLoadState('networkidle')
  await page.getByLabel('Key passphrase').fill(KEYPASS)
  await page.getByLabel('Confirm passphrase').fill(KEYPASS)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox').waitFor({ timeout: 60000 })
  const recovery = (await page.locator('code, pre').first().innerText()).trim(); log('recovery', recovery)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create key' }).click()
  await page.getByText('Unlocked (in memory)').waitFor({ timeout: 60000 })
  log('user key created'); await shot('02-key')
  // 3 new project
  await page.goto(`${BASE}/o/${orgSlug}`); await page.waitForLoadState('networkidle')
  await page.locator('[data-new-project="default"]').click()   // popup; the team comes from the button
  const npForm = page.locator('[data-new-project-form]'); await npForm.waitFor({ timeout: 5000 })
  await npForm.getByLabel('Name').fill('Dash App')
  await npForm.getByLabel('Slug').fill('dash-app')
  await page.locator('[data-new-project-submit]').click()
  await unlockIfAsked()
  await page.waitForURL(/\/p\/prj_/, { timeout: 30000 }); await page.waitForLoadState('networkidle')
  const pid = page.url().match(/prj_[A-Z0-9]+/)![0]; log('project', pid); await shot('03-project')
  const proj = await page.evaluate(async (pid) => (await fetch(`/v1/projects/${pid}`, { credentials: 'include' })).json(), pid)
  const pk = proj.signing_keys[0].pub; log('pub', pk, 'active', proj.active_kid)
  // 4 env editor publish v1
  await page.goto(`${BASE}/p/${pid}/env/production`); await page.waitForLoadState('networkidle')
  const addRow = async (k: string, v: string) => {
    await page.getByRole('button', { name: '+ Add key' }).click()
    await page.locator('input[placeholder="API_URL"]').last().fill(k)
    await page.locator('tbody tr').last().locator('input').nth(1).fill(v)
  }
  await addRow('API_URL', 'https://api.dash.example.com'); await addRow('FEATURE_X', 'true')
  await page.getByRole('button', { name: /^Publish v1$/ }).click(); await confirmOk()
  await unlockIfAsked()
  await page.getByText(/Published v1/).waitFor({ timeout: 30000 }); log('published v1'); await shot('04-published-v1')
  let latest = await (await fetch(`${CDN}/v1/p/${pid}/production/latest`)).json()
  const dec = (p: string) => JSON.parse(Buffer.from(p, 'base64url').toString())
  log('cdn v1', dec(latest.payload).version, dec(latest.payload).values)
  // 5 edit + publish v2
  await page.locator('tbody tr').first().locator('input').nth(1).fill('https://api2.dash.example.com')
  await page.getByRole('button', { name: /^Publish v2$/ }).click(); await confirmOk()
  await unlockIfAsked()
  await page.getByText(/Published v2/).waitFor({ timeout: 30000 }); log('published v2')
  latest = await (await fetch(`${CDN}/v1/p/${pid}/production/latest`)).json()
  log('cdn v2', dec(latest.payload).version, dec(latest.payload).prev?.slice(0, 20), dec(latest.payload).values.API_URL)
  // 6 releases + chain verify
  await page.goto(`${BASE}/p/${pid}/env/production/releases`); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /Verify chain/ }).click()
  await page.waitForTimeout(4000)
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
  const m = body.match(/(Chain[^.]*\.|chain[^.]*verified[^.]*\.|[^.]*links? verified[^.]*\.)/i)
  log('chain notice:', m ? m[0] : body.slice(body.indexOf('Verify chain'), body.indexOf('Verify chain') + 260)); await shot('05-releases')
  // 7 setup page snippet contains public key
  await page.goto(`${BASE}/p/${pid}/setup`); await page.waitForLoadState('networkidle')
  const hasPk = (await page.content()).includes(pk); log('setup page has public key:', hasPk); await shot('06-setup')
  // every stack's tab: its steps carry the key, the address names the stack, and the choice is remembered
  const stacks = await page.locator('[data-stack]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.stack!))
  for (const s of stacks) {
    await page.locator(`[data-stack="${s}"]`).click()
    await page.locator(`[data-setup-stack="${s}"]`).waitFor()
    if (!page.url().endsWith(`?stack=${s}`)) throw new Error(`setup: address after picking ${s}: ${page.url()}`)
    if (!(await page.locator('[data-setup-step]').allInnerTexts()).join('\n').includes(pk)) throw new Error(`setup: no public key in the steps for ${s}`)
  }
  await page.goto(`${BASE}/p/${pid}/setup`)
  await page.locator(`[data-setup-stack="${stacks.at(-1)}"]`).waitFor()
  await page.locator('[role=tab][aria-selected=true]').press('Home')
  await page.locator(`[data-setup-stack="${stacks[0]}"]`).waitFor()
  log('setup stacks:', stacks.join(' '))
  // 8 key rotation wizard: generate → (re-grant: self already granted) → deploy checkbox → activate → retire old → publish v3 with new key
  const getProject = () => page.evaluate(async (pid) => (await fetch(`/v1/projects/${pid}`, { credentials: 'include' })).json(), pid)
  const oldKid: string = proj.active_kid
  await page.goto(`${BASE}/p/${pid}/keys`); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Generate new key' }).click()
  await unlockIfAsked()
  const deployedBox = page.getByRole('checkbox', { name: /I have deployed/ })
  await deployedBox.waitFor({ timeout: 30000 })
  const afterGen = await getProject()
  const newKid: string = afterGen.signing_keys.find((k: any) => k.kid !== oldKid && k.status === 'active').kid
  log('rotation: generated', newKid, '(active still', afterGen.active_kid + ')')
  const stepStatus = async (n: number) => page.locator(`[data-step="${n}"]`).getAttribute('data-status')
  log('rotation steps', await Promise.all([1, 2, 3, 4, 5].map(stepStatus)))
  await deployedBox.check()
  await page.getByRole('button', { name: `Activate ${newKid}` }).click()
  const retireBtn = page.getByRole('button', { name: `Retire ${oldKid}` }).first()
  await retireBtn.waitFor({ timeout: 30000 })
  const afterAct = await getProject(); log('rotation: active now', afterAct.active_kid)
  await retireBtn.click(); await confirmOk()
  await retireBtn.waitFor({ state: 'detached', timeout: 30000 })
  await page.waitForTimeout(500)
  const afterRetire = await getProject()
  log('rotation: old key status', afterRetire.signing_keys.find((k: any) => k.kid === oldKid).status, '| steps', await Promise.all([1, 2, 3, 4, 5].map(stepStatus)))
  await shot('07-rotation')
  if (afterRetire.active_kid !== newKid) throw new Error('rotation: active_kid not switched')
  await page.goto(`${BASE}/p/${pid}/env/production`); await page.waitForLoadState('networkidle')
  await page.locator('tbody tr').first().locator('input').nth(1).fill('https://api3.dash.example.com')
  await page.getByRole('button', { name: /^Publish v3$/ }).click(); await confirmOk()
  await unlockIfAsked()
  await page.getByText(/Published v3/).waitFor({ timeout: 30000 })
  latest = await (await fetch(`${CDN}/v1/p/${pid}/production/latest`)).json()
  log('cdn v3 kid', latest.kid, latest.kid === newKid ? '(new key ✓)' : '(UNEXPECTED)')
  if (latest.kid !== newKid) throw new Error('v3 not signed with the rotated key')
  // chain must still verify with retired + new key
  await page.goto(`${BASE}/p/${pid}/env/production/releases`); await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: /Verify chain/ }).click()
  await page.getByText(/all signatures valid/).waitFor({ timeout: 15000 }); log('chain verifies across rotation')

  // 9 webhooks: local receiver, create signed endpoint, send test, verify HMAC
  if (WEBHOOK) {
    const received: { headers: Record<string, string>; body: string }[] = []
    const server = Bun.serve({ port: 0, hostname: '0.0.0.0', fetch: async (req) => { received.push({ headers: Object.fromEntries(req.headers), body: await req.text() }); return new Response(null, { status: 204 }) } })
    const hookUrl = `http://${HOOK_HOST}:${server.port}/hooks/envfront`
    const SECRET = 'whsec_e2e_' + Date.now()
    try {
      await page.goto(`${BASE}/p/${pid}/webhooks`); await page.waitForLoadState('networkidle')
      await page.locator('input[type=url]').fill(hookUrl)
      await page.locator('input[aria-label="signing secret"]').fill(SECRET)
      await page.getByRole('button', { name: 'Add webhook' }).click()
      await page.locator('[data-webhook]').first().waitFor({ timeout: 15000 }); log('webhook created', hookUrl)
      await page.getByRole('button', { name: 'Send test' }).first().click()
      const deadline = Date.now() + 25000
      while (!received.length && Date.now() < deadline) await page.waitForTimeout(500)
      if (!received.length) throw new Error('no webhook delivery received within 25s (is cmd/worker running? set E2E_HOOK_HOST if it runs in Docker; E2E_WEBHOOK=0 to skip)')
      const r = received[0]!
      const sig = r.headers['x-envfront-signature'] ?? ''
      const m = /t=(\d+),v1=([0-9a-f]+)/.exec(sig)
      const want = m ? createHmac('sha256', SECRET).update(`${m[1]}.${r.body}`).digest('hex') : ''
      const evt = JSON.parse(r.body)
      log('webhook received', { event: r.headers['x-envfront-event'], delivery: r.headers['x-envfront-delivery'], bodyEvent: evt.event, hmacOk: !!m && want === m[2] })
      if (!m || want !== m[2]) throw new Error('webhook HMAC mismatch')
      await page.waitForTimeout(3000)
      const statuses = await page.locator('[data-delivery]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))
      log('deliveries table statuses', statuses); await shot('08-webhooks')
    } finally { server.stop(true) }
  } else warnings.push('webhook step skipped (E2E_WEBHOOK=0)')

  // 10 account + tokens pages render; change the login password (other sessions revoked, this one kept)
  await page.goto(`${BASE}/me`); await page.waitForLoadState('networkidle')
  await page.locator('[data-change-password]').click()
  const pwForm = page.locator('[data-change-password-form]')
  await pwForm.waitFor({ timeout: 5000 })
  const pwIn = pwForm.locator('input[type=password]')
  await pwIn.nth(0).fill(PASS); await pwIn.nth(1).fill(PASS2); await pwIn.nth(2).fill(PASS2)
  await page.locator('[data-change-password-confirm]').click()
  await page.locator('[data-password-changed]').waitFor({ timeout: 15000 })
  PASS = PASS2
  const meAfterPw = await page.evaluate(async () => (await fetch('/v1/me', { credentials: 'include' })).status)
  if (meAfterPw !== 200) throw new Error('session must survive its own password change, got ' + meAfterPw)
  log('login password changed; session kept')
  log('account page shows email:', (await page.locator('body').innerText()).includes(email))
  await page.goto(`${BASE}/me/tokens`); await page.waitForLoadState('networkidle')
  log('tokens page:', await page.getByText('Your CLI tokens').isVisible())

  // 12 (M3) members page + invite flow. Free plan = single user → expect the 402 plan_limit notice unless the org
  //     was bumped to plan "team" (E2E_PLAN_BUMP=1, needs mongosh + the stack's Mongo).
  if (INVITE) {
    if (PLAN_BUMP) {
      const devSwitch = (await page.evaluate(async (slug) => (await (await fetch(`/v1/orgs/${slug}/billing`, { credentials: 'include' })).json()).dev_plan_switch, orgSlug)) === true
      if (devSwitch) {
        // dev tool: the billing page button "Use Team (dev)" → POST /billing/dev-plan
        await page.goto(`${BASE}/o/${orgSlug}/billing`); await page.waitForLoadState('networkidle')
        await page.locator('[data-dev-plan="team"]').click()
        await page.locator('[data-dev-plan-msg]').waitFor({ timeout: 15000 })
        log('plan bump (dev plan switch):', await page.locator('[data-dev-plan-msg]').innerText())
      } else if (process.env.E2E_PLAN_BUMP === '1') {
        const bump = Bun.spawnSync(['mongosh', '--quiet', MONGO_URI + '/' + MONGO_DB, '--eval', `db.orgs.updateOne({_id: ${JSON.stringify(org)}}, {$set: {plan: 'team', kind: 'team'}}).modifiedCount`])
        log('plan bump (mongosh):', bump.stdout.toString().trim() || bump.stderr.toString().trim())
      } else warnings.push('plan bump skipped: ENVFRONT_DEV_PLAN_SWITCH off and E2E_PLAN_BUMP!=1')
    }
    await page.goto(`${BASE}/o/${orgSlug}/members`); await page.waitForLoadState('networkidle')
    await page.locator('[data-members]').waitFor({ timeout: 15000 })
    const emailB = `dash-b-${Date.now()}@example.com`
    const inviteForm = page.locator('[data-invites]')
    if (!(await inviteForm.isVisible().catch(() => false))) throw new Error('invite block not rendered for an org admin')
    await page.locator('[data-invite-email]').fill(emailB)
    await pick(page.locator('[data-invite-role]'), 'member')
    const teamOpts: string[] = (await page.evaluate(async (slug) => (await (await fetch(`/v1/orgs/${slug}/teams`, { credentials: 'include' })).json()).items.map((t: any) => t.id), orgSlug))
    if (teamOpts.length) { await pick(page.locator('[data-invite-team]'), teamOpts[0]!); await pick(page.locator('[data-invite-team-role]'), 'viewer') }
    await page.locator('[data-invite-send]').click()
    const created = page.locator('[data-invite-created]')
    const limited = page.locator('[data-plan-error="plan_limit"]')
    await Promise.race([created.waitFor({ timeout: 15000 }), limited.waitFor({ timeout: 15000 })]).catch(() => {})
    if (await limited.isVisible().catch(() => false)) {
      log('invite blocked by plan limit (free plan) → 402 notice rendered ✓'); await shot('09-invite-402')
      warnings.push('invite flow stopped at plan_limit (run with E2E_PLAN_BUMP=1 for the full flow)')
    } else if (await created.isVisible().catch(() => false)) {
      const acceptUrl = (await created.locator('pre').innerText()).trim(); log('invite created', acceptUrl.replace(/\/invite\/.*/, '/invite/…'))
      await shot('09-invite-created')
      // pending list shows it
      await page.locator(`[data-invite="${emailB}"]`).waitFor({ timeout: 10000 })
      // user B: fresh context, signup with ?next= back to the invite, accept
      const ctxB = await browser.newContext(); const pageB = await ctxB.newPage()
      pageB.on('dialog', (d) => void d.accept())
      try {
        const invitePath = new URL(acceptUrl).pathname + new URL(acceptUrl).search
        await pageB.goto(BASE + invitePath); await pageB.waitForLoadState('networkidle')
        await pageB.locator('[data-invite-page]').waitFor({ timeout: 15000 })
        await pageB.getByRole('link', { name: 'Create account' }).click()
        await pageB.waitForURL(/\/signup/, { timeout: 15000 })
        await signUp(pageB, emailB, 'Dash B')
        await pageB.waitForURL(/\/invite\//, { timeout: 20000 }); await pageB.waitForLoadState('networkidle')
        await pageB.locator('[data-invite-accept]').click()
        await pageB.waitForURL(new RegExp(`/o/${orgSlug}`), { timeout: 20000 })
        log('user B accepted the invite and landed on the org')
      } finally { await ctxB.close() }
      await page.reload(); await page.waitForLoadState('networkidle')
      const rowB = page.locator(`[data-member="${emailB}"]`)
      await rowB.waitFor({ timeout: 15000 })
      const teamRole = teamOpts.length ? (await picked(rowB.locator('[data-team-role]').first()).catch(() => '')) ?? '' : ''
      log('member B listed; team role:', teamRole || '(n/a)'); await shot('10-members')
      // org role edit round-trip
      await pick(rowB.locator('[data-org-role]'), 'admin'); await page.waitForTimeout(1500)
      await page.reload(); await page.waitForLoadState('networkidle')
      log('member B org role after edit:', await picked(page.locator(`[data-member="${emailB}"] [data-org-role]`)))
    } else throw new Error('invite: neither created nor plan_limit notice appeared')
  } else warnings.push(M3 ? 'invite step skipped (E2E_INVITE=0)' : 'invite step skipped (E2E_M3=0)')

  // 13 (M3) key passphrase change → reload (locked) → publish with the NEW passphrase
  await page.goto(`${BASE}/me/key`); await page.waitForLoadState('networkidle')
  await page.locator('[data-change-passphrase]').click()
  const step1 = page.locator('[data-change-step="1"]')
  await step1.waitFor({ timeout: 5000 })
  const pw = step1.locator('input[type=password]')
  await pw.nth(0).fill(KEYPASS); await pw.nth(1).fill(KEYPASS2); await pw.nth(2).fill(KEYPASS2)
  await step1.getByRole('button', { name: 'Continue' }).click()
  await page.locator('[data-change-step="2"]').waitFor({ timeout: 5000 })
  const recovery2 = (await page.locator('[data-change-step="2"] code, [data-change-step="2"] pre').first().innerText()).trim()
  await page.locator('[data-change-step="2"] input[type=checkbox]').check()
  await page.locator('[data-change-confirm]').click()
  await page.locator('[data-change-step="3"]').waitFor({ timeout: 90000 })
  KEYPASS = KEYPASS2
  log('passphrase changed; new recovery key captured'); await shot('11-passphrase')
  // 13b forgot passphrase: the OLD recovery key must be dead, the new one resets the passphrase (same keypair, grants intact)
  await page.goto(`${BASE}/me/key`); await page.waitForLoadState('networkidle')
  await page.locator('[data-recover-passphrase]').click()
  const rStep1 = page.locator('[data-recover-step="1"]')
  await rStep1.waitFor({ timeout: 5000 })
  const fillRecover = async (rec: string) => {
    await rStep1.locator('input.mono').fill(rec)
    const rp = rStep1.locator('input[type=password]')
    await rp.nth(0).fill(KEYPASS3); await rp.nth(1).fill(KEYPASS3)
    await rStep1.getByRole('button', { name: 'Continue' }).click()
    await page.locator('[data-recover-step="2"]').waitFor({ timeout: 5000 })
    await page.locator('[data-recover-step="2"] input[type=checkbox]').check()
    await page.locator('[data-recover-confirm]').click()
  }
  await fillRecover(recovery) // the original one: rotated away by the passphrase change
  await rStep1.waitFor({ timeout: 90000 })
  const oldRecErr = await rStep1.locator('[data-recover-error]').innerText()
  log('old recovery key refused:', oldRecErr.slice(0, 60))
  await fillRecover(recovery2.toLowerCase())
  await page.locator('[data-recover-step="3"]').waitFor({ timeout: 90000 })
  KEYPASS = KEYPASS3
  log('passphrase reset with the recovery key'); await shot('11b-recovery')
  await page.goto(`${BASE}/p/${pid}/env/production`); await page.waitForLoadState('networkidle')
  await page.locator('tbody tr').first().locator('input').nth(1).fill('https://api4.dash.example.com')
  await page.getByRole('button', { name: /^Publish v4$/ }).click(); await confirmOk()
  if (!(await unlockIfAsked())) throw new Error('expected the unlock modal after reload')
  await page.getByText(/Published v4/).waitFor({ timeout: 30000 }); log('published v4 after unlocking with the recovered passphrase (grants intact)')
  // 13c lost BOTH passphrase and recovery key: reset the user key (new keypair, grants deleted) → the project needs a rotation (sole signer) → rotate → publish v5
  await page.goto(`${BASE}/me/key`); await page.waitForLoadState('networkidle')
  const pubBefore: string = (await page.evaluate(async () => (await fetch('/v1/me/user-key', { credentials: 'include' })).json())).pub
  await page.locator('[data-reset-userkey]').click()
  const rs1 = page.locator('[data-reset-step="1"]')
  await rs1.locator(`[data-reset-project="${pid}"]`).waitFor({ timeout: 15000 })
  const needsRotation = await rs1.locator(`[data-reset-project="${pid}"]`).getAttribute('data-needs-rotation')
  log('reset impact: project needs rotation =', needsRotation)
  if (needsRotation !== 'true') throw new Error('sole signer must be flagged for rotation')
  await rs1.locator('[data-reset-phrase]').fill('reset my key')
  await page.locator('[data-reset-continue]').click()
  const rs2 = page.locator('[data-reset-step="2"]'); await rs2.waitFor({ timeout: 5000 })
  const rp2 = rs2.locator('input[type=password]'); await rp2.nth(0).fill(KEYPASS4); await rp2.nth(1).fill(KEYPASS4)
  await rs2.getByRole('button', { name: 'Continue' }).click()
  await page.locator('[data-reset-step="3"]').waitFor({ timeout: 5000 })
  await page.locator('[data-reset-step="3"] input[type=checkbox]').check()
  await page.locator('[data-reset-confirm]').click()
  await page.locator('[data-reset-step="4"]').waitFor({ timeout: 90000 })
  KEYPASS = KEYPASS4
  const pubAfter: string = (await page.evaluate(async () => (await fetch('/v1/me/user-key', { credentials: 'include' })).json())).pub
  const grantsAfter = await page.evaluate(async (pid) => (await (await fetch(`/v1/projects/${pid}/grants/me`, { credentials: 'include' })).json()).items.length, pid)
  log('user key reset: pub changed =', pubBefore !== pubAfter, '| my grants now =', grantsAfter); await shot('11c-userkey-reset')
  if (pubBefore === pubAfter || grantsAfter !== 0) throw new Error('user key reset did not replace the key / delete grants')
  await page.locator('[data-reset-step="4"] a', { hasText: 'Rotate key' }).click()
  await page.waitForURL(new RegExp(`/p/${pid}/keys`), { timeout: 15000 }); await page.waitForLoadState('networkidle')
  const beforeRot = await getProject(); const lostKid: string = beforeRot.active_kid
  await page.getByRole('button', { name: 'Generate new key' }).click()
  await unlockIfAsked()
  const deployedBox2 = page.getByRole('checkbox', { name: /I have deployed/ })
  await deployedBox2.waitFor({ timeout: 30000 })
  const afterGen2 = await getProject()
  const kid3: string = afterGen2.signing_keys.find((k: any) => k.kid !== lostKid && k.status === 'active').kid
  await deployedBox2.check()
  await page.getByRole('button', { name: `Activate ${kid3}` }).click()
  await page.getByRole('button', { name: `Retire ${lostKid}` }).first().waitFor({ timeout: 30000 })
  log('rotated after reset: active', (await getProject()).active_kid, '(lost key', lostKid + ')')
  await page.goto(`${BASE}/p/${pid}/env/production`); await page.waitForLoadState('networkidle')
  await page.locator('tbody tr').first().locator('input').nth(1).fill('https://api5.dash.example.com')
  await page.getByRole('button', { name: /^Publish v5$/ }).click(); await confirmOk()
  await unlockIfAsked()
  await page.getByText(/Published v5/).waitFor({ timeout: 30000 })
  latest = await (await fetch(`${CDN}/v1/p/${pid}/production/latest`)).json()
  log('cdn v5 kid', latest.kid, latest.kid === kid3 ? '(key rotated after user-key reset ✓)' : '(UNEXPECTED)')
  if (latest.kid !== kid3) throw new Error('v5 not signed with the key generated after the reset')

  if (M3) {
  // 14 (M3) usage page renders (counters are flushed by the worker once a minute, so rows may be empty)
  for (let i = 0; i < 5; i++) await fetch(`${CDN}/v1/p/${pid}/production/latest`)
  await page.goto(`${BASE}/o/${orgSlug}/usage`); await page.waitForLoadState('networkidle')
  await page.locator('[data-usage-chart]').waitFor({ timeout: 15000 })
  const usageRows = await page.locator('[data-usage-project]').count()
  log('usage page rendered; project rows:', usageRows); await shot('12-usage')

  // 15 (M3) audit export downloads ≥ 1 row
  await page.goto(`${BASE}/o/${orgSlug}/audit`); await page.waitForLoadState('networkidle')
  await page.locator('[data-audit]').waitFor({ timeout: 15000 })
  const auditRows = await page.locator('[data-audit-row]').count()
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.locator('[data-export="csv"]').click()])
  const csv = await Bun.file((await dl.path())!).text()
  const lines = csv.split('\n').filter((l) => l.trim())
  log('audit rows on page:', auditRows, '| export csv lines:', lines.length, '| first:', lines[0]?.slice(0, 80))
  if (lines.length < 2) throw new Error('audit export has no data rows')

  // 16 (M3) billing + SSO pages
  await page.goto(`${BASE}/o/${orgSlug}/billing`); await page.waitForLoadState('networkidle')
  await page.locator('[data-billing]').waitFor({ timeout: 15000 })
  const billingDisabled = await page.locator('[data-billing-disabled]').isVisible().catch(() => false)
  const planCards = await page.locator('[data-plan]').count()
  log('billing page: disabled notice =', billingDisabled, '| plan cards =', planCards); await shot('13-billing')
  if (planCards !== 3) throw new Error('billing page did not render 3 plan cards')
  await page.goto(`${BASE}/o/${orgSlug}/sso`); await page.waitForLoadState('networkidle')
  await page.locator('[data-sso]').waitFor({ timeout: 15000 })
  log('sso page rendered; enabled checkbox disabled (non-org plan):', await page.locator('[data-sso-enabled]').isDisabled())
  } else warnings.push('M3 server steps skipped (E2E_M3=0)')

  // 11 reload wipes key material
  await page.goto(`${BASE}/me/key`); await page.waitForLoadState('networkidle')
  const lockedAfterReload = await page.locator('[data-key-pill="locked"]').isVisible().catch(() => false)
  log('locked after reload (memory wiped):', lockedAfterReload)

  // 15 password reset by mail: logout → forgot → link from the api log (log:// mail driver) → new password → old one refused
  if (API_LOG) {
    const { readFileSync } = await import('node:fs')
    await page.locator('[data-account-open]').click(); await page.locator('[data-logout]').click(); await page.waitForURL(/\/login/, { timeout: 15000 })
    await page.locator('[data-forgot-link]').click(); await page.waitForURL(/\/forgot-password/, { timeout: 15000 })
    await page.getByLabel('Email').fill(email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await page.locator('[data-forgot-sent]').waitFor({ timeout: 15000 })
    let resetTok = ''
    for (let i = 0; i < 20 && !resetTok; i++) {
      const m = [...readFileSync(API_LOG, 'utf8').matchAll(/reset-password\/([A-Za-z0-9_-]{20,})/g)].pop()
      if (m) resetTok = m[1]; else await page.waitForTimeout(500)
    }
    if (!resetTok) throw new Error('no reset link in ' + API_LOG)
    await page.goto(`${BASE}/reset-password/${resetTok}`); await page.waitForLoadState('networkidle')
    const rIn = page.locator('[data-reset-form] input[type=password]')
    await rIn.nth(0).fill(PASS3); await rIn.nth(1).fill(PASS3)
    await page.getByRole('button', { name: 'Set new password' }).click()
    await page.locator('[data-reset-state="ok"]').waitFor({ timeout: 15000 })
    await page.goto(`${BASE}/reset-password/${resetTok}`); await page.waitForLoadState('networkidle')
    await rIn.nth(0).fill(PASS3); await rIn.nth(1).fill(PASS3)
    await page.getByRole('button', { name: 'Set new password' }).click()
    const reuse = await page.locator('[data-reset-state]').getAttribute('data-reset-state', { timeout: 15000 })
    log('reset link reuse →', reuse)
    const oldLogin = await page.evaluate(async ([e, p]) => (await fetch('/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: e, password: p }) })).status, [email, PASS])
    const newLogin = await page.evaluate(async ([e, p]) => (await fetch('/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: e, password: p }) })).status, [email, PASS3])
    log('login with old password →', oldLogin, '| new password →', newLogin)
    if (oldLogin !== 401 || newLogin !== 200 || reuse !== 'invalid') throw new Error('password reset outcome wrong')
    PASS = PASS3
    await shot('14-password-reset')
  } else warnings.push('password reset step skipped (set E2E_API_LOG to the api log file)')
  console.log(JSON.stringify({ ok: true, pid, warnings, errors: errs }))
} catch (e) {
  await shot('99-fail'); console.log('FAIL', (e as Error).message); console.log(JSON.stringify({ errors: errs }))
  console.log('URL', page.url())
  process.exitCode = 1
} finally { await browser.close() }
