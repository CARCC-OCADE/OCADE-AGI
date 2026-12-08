/** Safe, local explanations; raw network replies and key material never become UI copy. */
export class CompanionError extends Error {
  override name = 'CompanionError'
}
