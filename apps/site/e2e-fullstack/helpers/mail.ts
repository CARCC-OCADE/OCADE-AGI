import { mailpitUrl } from "./env";

interface Listed {
  id: string;
  to: string[];
  subject: string;
}

async function getJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** Messages for one recipient. Mailpit first, then the older Inbucket API as a fallback. */
async function list(email: string): Promise<Listed[]> {
  const base = mailpitUrl();
  const mailpit = (await getJson(`${base}/api/v1/messages?limit=200`)) as {
    messages?: { ID: string; Subject?: string; To?: { Address?: string }[] }[];
  } | null;
  if (mailpit?.messages) {
    return mailpit.messages
      .map((m) => ({ id: m.ID, subject: m.Subject ?? "", to: (m.To ?? []).map((t) => (t.Address ?? "").toLowerCase()) }))
      .filter((m) => m.to.includes(email.toLowerCase()));
  }
  const inbucket = (await getJson(`${base}/api/v1/mailbox/${encodeURIComponent(email.split("@")[0])}`)) as
    | { id: string; subject?: string }[]
    | null;
  return (inbucket ?? []).map((m) => ({ id: m.id, subject: m.subject ?? "", to: [email.toLowerCase()] }));
}

async function body(email: string, id: string): Promise<string> {
  const base = mailpitUrl();
  const mailpit = (await getJson(`${base}/api/v1/message/${id}`)) as { HTML?: string; Text?: string } | null;
  if (mailpit) return `${mailpit.HTML ?? ""}\n${mailpit.Text ?? ""}`;
  const inbucket = (await getJson(`${base}/api/v1/mailbox/${encodeURIComponent(email.split("@")[0])}/${id}`)) as {
    body?: { html?: string; text?: string };
  } | null;
  return `${inbucket?.body?.html ?? ""}\n${inbucket?.body?.text ?? ""}`;
}

export interface Mailbox {
  /** Waits for a message that arrived after this mailbox was opened (or after the last wait). */
  next(timeoutMs?: number): Promise<{ code: string | null; link: string | null }>;
}

/** Snapshot the recipient's current messages, then return only messages that arrive afterwards. */
export async function openMailbox(email: string): Promise<Mailbox> {
  const seen = new Set((await list(email)).map((m) => m.id));
  return {
    async next(timeoutMs = 45_000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const fresh = (await list(email)).filter((m) => !seen.has(m.id));
        if (fresh.length > 0) {
          const message = fresh[fresh.length - 1];
          for (const m of fresh) seen.add(m.id);
          const text = await body(email, message.id);
          const code = /E2E-CODE:\s*(\d{6})/.exec(text)?.[1] ?? null;
          const href = /E2E-LINK:\s*<a href="([^"]+)"/.exec(text)?.[1] ?? /E2E-LINK:\s*(https?:\/\/\S+)/.exec(text)?.[1] ?? null;
          return { code, link: href ? href.replaceAll("&amp;", "&") : null };
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      const all = await list(email);
      throw new Error(`no new mail for ${email} within ${timeoutMs} ms; ${all.length} earlier message(s): ${all.map((m) => m.subject).join(", ")}`);
    },
  };
}
