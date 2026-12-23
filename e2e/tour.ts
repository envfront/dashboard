// Screenshot tour: every screen of the dashboard, light and dark, at 1440 and 390, full page. For looking at the UI,
// not for asserting behaviour (that is smoke.ts). It signs up one throwaway account, makes its user key, a project, a
// webhook, a saved draft and three releases, then photographs the screens four times.
//
// Needs a running stack with email verification off (../dev.sh, the default there):
//   DASH_URL=http://localhost:<dashboard port> OUT=/some/folder bun e2e/tour.ts
// Writes $OUT/<light|dark>-<1440|390>/<nn>-<name>.png, prints one line per file and every page error and console error,
// and exits 1 if there was any. Uses Playwright's Chromium, or the installed Chrome when that is not there.
// TOUR_ONLY=<regex> keeps only screens whose name matches; TOUR_PASSES=light-1440,dark-390 keeps only those passes.
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.DASH_URL
const OUT = process.env.OUT
if (!BASE || !OUT) {
  console.error('set DASH_URL and OUT (see the header of e2e/tour.ts)')
  process.exit(2)
}
const ONLY = process.env.TOUR_ONLY ? new RegExp(process.env.TOUR_ONLY) : null
const PASSES = (['light-1440', 'light-390', 'dark-1440', 'dark-390'] as const).filter((p) => !process.env.TOUR_PASSES || process.env.TOUR_PASSES.split(',').includes(p))
const PASS = 'tour-password-123'
const KEYPASS = 'tour key passphrase 42'
const email = `tour-${Date.now()}-${process.pid}@example.com` // the pid lets several passes run side by side
const errors: string[] = []
let where = 'setup'

function watch(page: Page) {
  page.on('pageerror', (e) => {
    errors.push(`${where}: pageerror: ${e.message}`)
    console.log('PAGEERROR', where, e.message)
  })
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const url = m.location().url
    // "not signed in" and "no SSO configured yet" are answers the app expects; the browser logs them anyway
    if (/status of 401/.test(m.text()) && /\/v1\/me$/.test(url)) return
    if (/status of (402|404)/.test(m.text()) && /\/v1\/orgs\/[^/]+\/sso$/.test(url)) return
    errors.push(`${where}: console: ${m.text()} ${url}`)
    console.log('CONSOLE', where, m.text(), url)
  })
}

const settle = async (page: Page, ms = 350) => {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.evaluate(() => document.fonts.ready.then(() => true))
  await page.waitForTimeout(ms)
}
const go = async (page: Page, path: string) => {
  await page.goto(BASE + path)
  await settle(page)
}
const unlockIfAsked = async (page: Page) => {
  const input = page.locator('[data-unlock] input[type=password]')
  try {
    await input.waitFor({ state: 'visible', timeout: 3000 })
  } catch {
    return
  }
  await input.fill(KEYPASS)
  await page.locator('[data-unlock] button[type=submit]').click()
  await input.waitFor({ state: 'hidden', timeout: 30000 })
}

async function launch(): Promise<Browser> {
  try {
    return await chromium.launch({ headless: true })
  } catch {
    return await chromium.launch({ headless: true, channel: 'chrome' })
  }
}

/** Sign up, make the key, a project, a webhook, a draft and three releases. */
async function setup(ctx: BrowserContext) {
  const page = await ctx.newPage()
  watch(page)
  await go(page, '/signup')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.locator('[data-signup-step="details"]').waitFor({ timeout: 15000 })
  await page.getByLabel('Name').fill('Ada Tour')
  await page.locator('input[type=password]').fill(PASS)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.waitForURL(/\/me\/key/, { timeout: 15000 })
  await settle(page)
  const me = await page.evaluate(async () => (await fetch('/v1/me', { credentials: 'include' })).json())
  const org = me.orgs[0].slug as string

  await page.getByLabel('Key passphrase').fill(KEYPASS)
  await page.getByLabel('Confirm passphrase').fill(KEYPASS)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox').waitFor({ timeout: 60000 })
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Create key' }).click()
  await page.getByText('Unlocked (in memory)').waitFor({ timeout: 60000 })

  await go(page, `/o/${org}`)
  await page.locator('[data-new-project="default"]').click()
  const form = page.locator('[data-new-project-form]')
  await form.waitFor({ timeout: 5000 })
  await form.getByLabel('Name').fill('Storefront')
  await form.getByLabel('Slug').fill(`storefront-${Date.now().toString(36)}`)
  await page.locator('[data-new-project-submit]').click()
  await unlockIfAsked(page)
  await page.waitForURL(/\/p\/prj_/, { timeout: 30000 })
  await settle(page)
  const pid = page.url().match(/prj_[A-Z0-9]+/)![0]

  await go(page, `/p/${pid}/webhooks`)
  await page.locator('input[type=url]').fill('https://hooks.example.com/envfront')
  await page.getByRole('button', { name: 'Add webhook' }).click()
  await page.locator('[data-webhook]').first().waitFor({ timeout: 15000 })

  await go(page, `/p/${pid}/env/production`)
  const addRow = async (k: string, v: string) => {
    await page.getByRole('button', { name: '+ Add key' }).click()
    await page.locator('input[placeholder="API_URL"]').last().fill(k)
    await page.locator('tbody tr').last().locator('input').nth(1).fill(v)
  }
  const publish = async (v: number) => {
    await page.getByRole('button', { name: new RegExp(`^Publish v${v}$`) }).click()
    const ok = page.locator('[data-confirm-ok]')
    try {
      await ok.waitFor({ timeout: 1500 })
      await ok.click()
    } catch {
      /* the environment is not protected: no question */
    }
    await unlockIfAsked(page)
    await page.getByText(new RegExp(`Published v${v}`)).waitFor({ timeout: 30000 })
    await settle(page)
  }
  await addRow('API_URL', 'https://api.acme.dev')
  await addRow('CDN_URL', 'https://cdn.acme.dev')
  await addRow('FEATURE_CHECKOUT_V2', 'false')
  await addRow('SUPPORT_EMAIL', 'help@acme.dev')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await page.getByText('Draft saved.').waitFor({ timeout: 15000 })
  await publish(1)
  await page.locator('tbody tr').nth(2).locator('input').nth(1).fill('true')
  await publish(2)
  await page.locator('tbody tr').nth(0).locator('input').nth(1).fill('https://api2.acme.dev')
  await publish(3)
  await page.close()
  return { org, pid }
}

type Screen = { name: string; path: string; signedOut?: boolean; act?: (page: Page) => Promise<void> }

function screens(org: string, pid: string): Screen[] {
  const signupDetails = async (page: Page) => {
    await page.getByLabel('Email').fill(`tour-new-${Date.now()}@example.com`)
    await page.getByRole('button', { name: 'Continue' }).click()
    // with verification off there is no code step
    await page.locator('[data-signup-step="code"], [data-signup-step="details"]').waitFor({ timeout: 15000 })
  }
  return [
    { name: 'login', path: '/login', signedOut: true },
    { name: 'signup-email', path: '/signup', signedOut: true },
    { name: 'signup-next', path: '/signup', signedOut: true, act: signupDetails },
    { name: 'forgot-password', path: '/forgot-password', signedOut: true },
    { name: 'home', path: '/' },
    { name: 'account', path: '/me' },
    { name: 'tokens', path: '/me/tokens' },
    { name: 'key', path: '/me/key' },
    { name: 'org-projects', path: `/o/${org}` },
    { name: 'new-project', path: `/o/${org}/new-project` },
    { name: 'members', path: `/o/${org}/members` },
    { name: 'billing', path: `/o/${org}/billing` },
    { name: 'usage', path: `/o/${org}/usage` },
    { name: 'audit', path: `/o/${org}/audit` },
    { name: 'sso', path: `/o/${org}/sso` },
    { name: 'org-settings', path: `/o/${org}/settings` },
    { name: 'project', path: `/p/${pid}` },
    { name: 'setup', path: `/p/${pid}/setup?stack=react` },
    { name: 'setup-next', path: `/p/${pid}/setup?stack=next` },
    { name: 'grants', path: `/p/${pid}/grants` },
    { name: 'keys', path: `/p/${pid}/keys` },
    { name: 'webhooks', path: `/p/${pid}/webhooks` },
    { name: 'draft', path: `/p/${pid}/env/production` },
    {
      name: 'draft-unsaved',
      path: `/p/${pid}/env/production`,
      act: async (page) => {
        await page.locator('tbody tr').nth(3).locator('input').nth(1).fill('support@acme.dev')
        await page.locator('[data-draft-dirty]').waitFor()
      },
    },
    {
      name: 'releases',
      path: `/p/${pid}/env/production/releases`,
      act: async (page) => {
        await page.getByRole('button', { name: /Verify chain/ }).click()
        await page.getByText(/all signatures valid/).waitFor({ timeout: 20000 })
        await page.locator('[data-release="2"]').click()
        await page.locator('[data-release-values]').waitFor({ timeout: 15000 })
      },
    },
    {
      name: 'unlock-modal',
      path: `/p/${pid}`,
      act: async (page) => {
        await page.locator('[data-key-unlock]').click()
        await page.locator('[data-unlock] input[type=password]').waitFor()
      },
    },
    {
      name: 'account-menu',
      path: `/p/${pid}`,
      act: async (page) => {
        await page.locator('[data-account-open]').click()
        await page.locator('[data-account-popup]').waitFor()
      },
    },
    { name: 'not-found', path: '/no-such-page' },
  ]
}

const browser = await launch()
const started = Date.now()
try {
  const first = await browser.newContext()
  const { org, pid } = await setup(first)
  const session = await first.storageState()
  await first.close()
  console.log(`account ${email}, org ${org}, project ${pid}`)

  for (const pass of PASSES) {
    const [theme, width] = pass.split('-') as [string, string]
    const dir = `${OUT}/${pass}`
    mkdirSync(dir, { recursive: true })
    const options = { viewport: { width: Number(width), height: width === '390' ? 844 : 900 }, colorScheme: theme as 'light' | 'dark' }
    const signedIn = await browser.newContext({ ...options, storageState: session })
    const signedOut = await browser.newContext(options)
    // the app's own preference (src/lib/theme.ts), set before the app starts
    for (const c of [signedIn, signedOut]) await c.addInitScript((t) => localStorage.setItem('envfront:theme', t), theme)
    let n = 0
    for (const s of screens(org, pid)) {
      n++
      if (ONLY && !ONLY.test(s.name)) continue
      where = `${pass} ${s.name}`
      const page = await (s.signedOut ? signedOut : signedIn).newPage()
      watch(page)
      const file = `${dir}/${String(n).padStart(2, '0')}-${s.name}.png`
      try {
        await go(page, s.path)
        if (s.act) {
          await s.act(page)
          await settle(page)
        }
        await page.screenshot({ path: file, fullPage: true })
        // a page wider than its window is a layout bug (phones above all)
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        console.log(file + (over > 0 ? `  (scrolls sideways by ${over}px)` : ''))
      } catch (e) {
        errors.push(`${where}: ${(e as Error).message.split('\n')[0]}`)
        console.log('FAILED', where, (e as Error).message.split('\n')[0])
        await page.screenshot({ path: file, fullPage: true }).catch(() => {})
      }
      await page.close()
    }
    await signedIn.close()
    await signedOut.close()
  }
} finally {
  await browser.close()
}
console.log(`done in ${Math.round((Date.now() - started) / 1000)}s, ${errors.length} error(s)`)
for (const e of errors) console.log('  ' + e)
process.exit(errors.length ? 1 : 0)
