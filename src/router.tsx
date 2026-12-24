import { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { ApiError } from '@/api/client'
import { fetchMe, qk, type Me } from '@/api/hooks'
import { Layout, NotFoundPage, RouteErrorPage } from '@/components/Layout'
import { Spinner } from '@/components/ui'
import { VerifyPage, VerifyTokenPage } from '@/pages/verify'
import { ForgotPasswordPage, ResetPasswordPage, ResetPasswordTokenPage } from '@/pages/password'
import { DevicePage, LoginPage, SignupPage } from '@/pages/auth'
import { VerifyLoginPage } from '@/pages/verifylogin'
import { MeSecurityPage } from '@/pages/security'
import { DraftTab, EnvLayout, ReleasesTab } from '@/pages/env'
import { HomePage } from '@/pages/home'
import { ProjectKeys } from '@/pages/keys'
import { MePage, MeTokensPage } from '@/pages/me'
import { MeKeyPage } from '@/pages/mekey'
import { ProjectWebhooks } from '@/pages/webhooks'
import { NewProjectPage, OrgLayout, OrgProjects } from '@/pages/org'
import { OrgMembers } from '@/pages/members'
import { OrgBilling } from '@/pages/billing'
import { OrgUsage } from '@/pages/usage'
import { OrgAudit } from '@/pages/audit'
import { OrgSSO } from '@/pages/sso'
import { OrgSettings } from '@/pages/orgsettings'
import { InvitePage } from '@/pages/invite'
import { safeNext } from '@/lib/safeNext'
import { ProjectGrants, ProjectLayout, ProjectOverview } from '@/pages/project'
import { ProjectSetup } from '@/pages/setup'
import { isStack, type StackId } from '@/lib/stacks'

// the server's "no" stays a no: only a lost connection or a 5xx is worth a second try
const retry = (failures: number, e: unknown) => failures < 1 && !(e instanceof ApiError && e.status < 500)
export const queryClient = new QueryClient({ defaultOptions: { queries: { retry, refetchOnWindowFocus: false } } })

type Ctx = { queryClient: QueryClient }

const rootRoute = createRootRouteWithContext<Ctx>()({
  beforeLoad: async ({ context }) => {
    const me: Me | null = await context.queryClient.ensureQueryData({ queryKey: qk.me, queryFn: fetchMe, staleTime: 60_000 })
    return { me }
  },
  component: Layout,
})

/** /login and /signup of someone who is signed in already (the landing's button leads to /signup): on to the app. */
function skipWhenSignedIn({ context, search }: { context: { me: Me | null }; search: { next?: string; error?: string } }) {
  if (context.me && !search.error) throw redirect({ href: safeNext(search.next, '/'), replace: true })
}

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (s: Record<string, unknown>): { next?: string; error?: string } => ({
    next: typeof s.next === 'string' ? s.next : undefined,
    error: typeof s.error === 'string' ? s.error : undefined,
  }),
  beforeLoad: skipWhenSignedIn,
  component: LoginPage,
})

// The first step is behind; the server sends OAuth and SSO sign-ins here itself.
const verifyLoginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login/verify',
  validateSearch: (s: Record<string, unknown>): { next?: string } => ({ next: typeof s.next === 'string' ? s.next : undefined }),
  beforeLoad: skipWhenSignedIn,
  component: VerifyLoginPage,
})

const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  validateSearch: (s: Record<string, unknown>): { next?: string } => ({ next: typeof s.next === 'string' ? s.next : undefined }),
  beforeLoad: skipWhenSignedIn,
  component: SignupPage,
})
const inviteRoute = createRoute({ getParentRoute: () => rootRoute, path: '/invite/$token', component: InvitePage })
// Single-use tokens: the $token route stashes the token and replaces the URL with the tokenless route (see lib/tokenStash).
const verifyTokenRoute = createRoute({ getParentRoute: () => rootRoute, path: '/verify/$token', component: VerifyTokenPage })
const verifyRoute = createRoute({ getParentRoute: () => rootRoute, path: '/verify', component: VerifyPage })
const forgotPasswordRoute = createRoute({ getParentRoute: () => rootRoute, path: '/forgot-password', component: ForgotPasswordPage })
const resetPasswordTokenRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reset-password/$token', component: ResetPasswordTokenPage })
const resetPasswordRoute = createRoute({ getParentRoute: () => rootRoute, path: '/reset-password', component: ResetPasswordPage })

const authed = createRoute({
  getParentRoute: () => rootRoute,
  id: '_authed',
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/login', search: { next: location.href } })
    return { me: context.me }
  },
})

const indexRoute = createRoute({ getParentRoute: () => authed, path: '/', component: HomePage })
const deviceRoute = createRoute({
  getParentRoute: () => authed,
  path: '/device',
  validateSearch: (s: Record<string, unknown>): { code?: string } => ({ code: typeof s.code === 'string' ? s.code : undefined }),
  component: DevicePage,
})
const meRoute = createRoute({ getParentRoute: () => authed, path: '/me', component: MePage })
const meTokensRoute = createRoute({ getParentRoute: () => authed, path: '/me/tokens', component: MeTokensPage })
const meSecurityRoute = createRoute({ getParentRoute: () => authed, path: '/me/security', component: MeSecurityPage })
const meKeyRoute = createRoute({ getParentRoute: () => authed, path: '/me/key', component: MeKeyPage })
const orgSearch = (s: Record<string, unknown>): { checkout?: string } => ({ checkout: typeof s.checkout === 'string' ? s.checkout : undefined })
const orgRoute = createRoute({ getParentRoute: () => authed, path: '/o/$org', validateSearch: orgSearch, component: OrgLayout })
const orgIndexRoute = createRoute({ getParentRoute: () => orgRoute, path: '/', component: OrgProjects })
const orgMembersRoute = createRoute({ getParentRoute: () => orgRoute, path: '/members', component: OrgMembers })
const orgBillingRoute = createRoute({ getParentRoute: () => orgRoute, path: '/billing', validateSearch: orgSearch, component: OrgBilling })
const orgUsageRoute = createRoute({ getParentRoute: () => orgRoute, path: '/usage', component: OrgUsage })
const orgAuditRoute = createRoute({ getParentRoute: () => orgRoute, path: '/audit', component: OrgAudit })
const orgSSORoute = createRoute({ getParentRoute: () => orgRoute, path: '/sso', component: OrgSSO })
const newProjectRoute = createRoute({
  getParentRoute: () => authed,
  path: '/o/$org/new-project',
  validateSearch: (s: Record<string, unknown>): { team?: string } => ({ team: typeof s.team === 'string' ? s.team : undefined }),
  component: NewProjectPage,
})
const orgSettingsRoute = createRoute({ getParentRoute: () => orgRoute, path: '/settings', component: OrgSettings })
const projectRoute = createRoute({ getParentRoute: () => authed, path: '/p/$pid', component: ProjectLayout })
const projectIndexRoute = createRoute({ getParentRoute: () => projectRoute, path: '/', component: ProjectOverview })
const projectSetupRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/setup',
  validateSearch: (s: Record<string, unknown>): { stack?: StackId } => ({ stack: isStack(s.stack) ? s.stack : undefined }),
  component: ProjectSetup,
})
const projectGrantsRoute = createRoute({ getParentRoute: () => projectRoute, path: '/grants', component: ProjectGrants })
const projectKeysRoute = createRoute({ getParentRoute: () => projectRoute, path: '/keys', component: ProjectKeys })
const projectWebhooksRoute = createRoute({ getParentRoute: () => projectRoute, path: '/webhooks', component: ProjectWebhooks })
const envRoute = createRoute({ getParentRoute: () => projectRoute, path: '/env/$env', component: EnvLayout })
const envIndexRoute = createRoute({ getParentRoute: () => envRoute, path: '/', component: DraftTab })
const envReleasesRoute = createRoute({ getParentRoute: () => envRoute, path: '/releases', component: ReleasesTab })

const routeTree = rootRoute.addChildren([
  loginRoute,
  verifyLoginRoute,
  signupRoute,
  inviteRoute,
  verifyTokenRoute,
  verifyRoute,
  forgotPasswordRoute,
  resetPasswordTokenRoute,
  resetPasswordRoute,
  authed.addChildren([
    indexRoute,
    deviceRoute,
    meRoute,
    meTokensRoute,
    meSecurityRoute,
    meKeyRoute,
    orgRoute.addChildren([orgIndexRoute, orgMembersRoute, orgBillingRoute, orgUsageRoute, orgAuditRoute, orgSSORoute, orgSettingsRoute]),
    newProjectRoute,
    projectRoute.addChildren([projectIndexRoute, projectSetupRoute, projectGrantsRoute, projectKeysRoute, projectWebhooksRoute, envRoute.addChildren([envIndexRoute, envReleasesRoute])]),
  ]),
])

export const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultNotFoundComponent: NotFoundPage,
  defaultErrorComponent: RouteErrorPage,
  defaultPendingComponent: Spinner,
  defaultPendingMs: 300,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
