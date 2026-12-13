/** The verdict on a customer's key, as the boundary is willing to report it. */
export type KeyCheck = "valid" | "invalid" | "quota" | "unavailable";

/**
 * Maps the pinned model's answer to a verdict on the key.
 *
 * A 404 means the model is not offered to this project. That is an operator
 * problem, and reporting it as an invalid key would tell every customer their
 * own key is wrong.
 */
export function keyCheckFromStatus(status: number): KeyCheck {
  if (status >= 200 && status < 300) {return "valid";}

  if (status === 429) {return "quota";}

  if (status === 404 || status >= 500) {return "unavailable";}

  return "invalid";
}
