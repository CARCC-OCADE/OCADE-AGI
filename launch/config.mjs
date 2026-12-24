// One place for the public contact details. The landing page, the legal pages, the app and every
// contact link read them from here; change a value and rebuild.
export const INVEST_EMAIL = 'haans@ocade.in'
export const LEGAL_EMAIL = 'legal@ocade.in'
export const PRIVACY_EMAIL = 'privacy@ocade.in'
export const HELLO_EMAIL = 'haans@ocade.in'
export const COMPANY = 'CARCC Private Limited'
export const COMPANY_ADDRESS = 'Bengaluru, Karnataka, India'
export const LEGAL_UPDATED = '23 December 2026'

// "Email us" opens the visitor's own mail app with a short draft.
export const INVEST_MAILTO = `mailto:${INVEST_EMAIL}?subject=${encodeURIComponent('Investing in OCADE')}&body=${encodeURIComponent('Hello OCADE team,\r\n\r\n')}`

/** Built with LANDING_ONLY=1, the site shows only the landing page: no way into the app, and every other address leads to it. */
export const LANDING_ONLY = process.env.LANDING_ONLY === '1'
