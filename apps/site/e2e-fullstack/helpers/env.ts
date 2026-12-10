/** Connection details exported by scripts/ci/e2e-fullstack/export-env.sh. Never logged. */
export function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; the full-stack e2e must run inside e2e-fullstack.yml's environment`);
  return value;
}

export const apiUrl = (): string => need("E2E_API_URL").replace(/\/+$/, "");
export const mailpitUrl = (): string => (process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324").replace(/\/+$/, "");
export const publishableKey = (): string => need("E2E_PUBLISHABLE_KEY");
export const adminKey = (): string => need("E2E_ADMIN_KEY");
export const accountDeleteBoots = (): boolean => process.env.E2E_FN_ACCOUNT_DELETE === "ok";

export function uniqueEmail(tag: string): string {
  return `e2e-${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.test`;
}
