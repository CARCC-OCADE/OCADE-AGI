// One place for the public contact details. The landing page, the legal pages, the app and every
// investor link read them from here; change a value and rebuild.
export const INVEST_EMAIL = 'invest@ocade.in'
export const CAREERS_EMAIL = 'careers@ocade.in'
export const LEGAL_EMAIL = 'legal@ocade.in'
export const PRIVACY_EMAIL = 'privacy@ocade.in'
export const HELLO_EMAIL = 'hello@ocade.in'
export const COMPANY = 'CARCC Private Limited'
export const COMPANY_ADDRESS = 'Bengaluru, Karnataka, India'
export const LINKEDIN_COMPANY = 'https://www.linkedin.com/company/145638956/'
export const LEGAL_UPDATED = '20 December 2026'

const q = s => encodeURIComponent(s)
const gmail = (to, subject, body) => `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${q(subject)}&body=${q(body)}`
const mailto = (to, subject, body) => `mailto:${to}?subject=${q(subject)}&body=${q(body)}`

const SUBJECT = 'Investment enquiry - OCADE'
const BODY = 'Name:\nFirm:\nHow you heard about OCADE:\n'
export const GMAIL_COMPOSE = gmail(INVEST_EMAIL, SUBJECT, BODY)
export const MAILTO = mailto(INVEST_EMAIL, SUBJECT, BODY)
// The subject is a template: the investor replaces the bracket with their name and firm.
export const DECK_COMPOSE = gmail(INVEST_EMAIL, 'Deck request – [Name, Firm]', BODY)
export const careersCompose = role => gmail(CAREERS_EMAIL, `Application – ${role}`, 'Name:\nLinkedIn or CV link:\nWhy OCADE:\n')
