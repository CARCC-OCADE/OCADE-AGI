import { platformKey, serviceRpc } from "../_shared/service.ts";
import { handlePair, parseBindOutcome, parseOutcome } from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = platformKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(request => handlePair(request, {
  async bind(input) {
    const row = await serviceRpc(SUPABASE_URL, SERVICE_KEY, "ocade_bind_device_pairing", {
      p_code_hash: input.codeHash,
      p_source_hash: input.sourceHash,
    });

    return parseBindOutcome(row);
  },
  async redeem(input) {
    const row = await serviceRpc(SUPABASE_URL, SERVICE_KEY, "ocade_redeem_device_pairing", {
      p_code_hash: input.codeHash,
      p_source_hash: input.sourceHash,
      p_device_name: input.deviceName,
      p_platform: input.platform,
      p_token_hash: input.tokenHash,
    });

    return parseOutcome(row);
  },
}));
