export const TERMS_URL = 'https://envfront.app/terms'
export const PRIVACY_URL = 'https://envfront.app/privacy'

/** The service at envfront.app, whose terms these are; false for a self-hosted dashboard and local development. */
export const isHosted = (hostname: string): boolean => hostname === 'app.envfront.app'
