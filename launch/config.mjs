// One place for the public contact details. The landing page, the legal pages, the app and every
// contact link read them from here; change a value and rebuild.
export const INVEST_EMAIL = 'haans@ocade.in'
export const LEGAL_EMAIL = 'legal@ocade.in'
export const PRIVACY_EMAIL = 'privacy@ocade.in'
export const HELLO_EMAIL = 'haans@ocade.in'
export const COMPANY = 'CARCC Private Limited'
export const COMPANY_ADDRESS = 'Bengaluru, Karnataka, India'
export const LEGAL_UPDATED = '25 December 2026'

// "Write to the founder" opens Gmail with the address, the subject and a short draft filled in.
export const INVEST_GMAIL = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(INVEST_EMAIL)}&su=${encodeURIComponent('Investing in OCADE')}&body=${encodeURIComponent(
  ['Hello Haans,', '', 'I read about OCADE and would like to talk.', '', 'Name:', 'Firm or city:', 'What I would like to know:', ''].join('\r\n'))}`

/** Built with LANDING_ONLY=1, the site shows only the landing page: no way into the app, and every other address leads to it. */
export const LANDING_ONLY = process.env.LANDING_ONLY === '1'

/** The colour of the landing page: emerald, ocean, violet or gold (story/colour.mjs). Any of them can be looked at with ?color=NAME. */
export const COLOUR = 'emerald'
