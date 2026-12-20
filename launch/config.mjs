// One place for the public contact details. Swap CONTACT_EMAIL for a domain address later and rebuild:
// the landing page, the legal pages and every investor link read it from here.
export const CONTACT_EMAIL = 'caeracadane28@gmail.com'
export const COMPANY = 'CARCC Private Limited'
export const COMPANY_ADDRESS = 'Bengaluru, Karnataka, India'
// Replace with the exact profile URLs once confirmed; search links always resolve in the meantime.
export const LINKEDIN_COMPANY = 'https://www.linkedin.com/search/results/companies/?keywords=CARCC%20Private%20Limited'
export const LINKEDIN_FOUNDER = 'https://www.linkedin.com/search/results/people/?keywords=Haans%20Antoni'
export const LEGAL_UPDATED = '20 December 2026'

const SUBJECT = 'Investment enquiry - OCADE'
const BODY = 'Name:\nFirm:\nHow you heard about OCADE:\n'
const q = s => encodeURIComponent(s)
export const GMAIL_COMPOSE = `https://mail.google.com/mail/?view=cm&fs=1&to=${CONTACT_EMAIL}&su=${q(SUBJECT)}&body=${q(BODY)}`
export const MAILTO = `mailto:${CONTACT_EMAIL}?subject=${q(SUBJECT)}&body=${q(BODY)}`
