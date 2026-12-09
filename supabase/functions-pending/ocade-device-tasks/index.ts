import { platformKey, serviceRpc } from "../_shared/service.ts";
import {
  handleTasks,
  parseClaim,
  parseDevice,
  parseProgress,
  parseReport,
  parseTasks,
  type Device,
} from "./handler.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = platformKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");

const rpc = (name: string, body: Record<string, unknown>) => serviceRpc(SUPABASE_URL, SERVICE_KEY, name, body);

Deno.serve(request => handleTasks(request, {
  async authenticate(tokenHash) {
    return parseDevice(await rpc("ocade_device_authenticate", { p_token_hash: tokenHash }));
  },
  async list(device: Device) {
    return parseTasks(await rpc("ocade_device_list_tasks", { p_device_id: device.deviceId, p_user_id: device.userId }));
  },
  async claim(device: Device, taskId: string) {
    return parseClaim(await rpc("ocade_device_claim_task", {
      p_device_id: device.deviceId,
      p_user_id: device.userId,
      p_task_id: taskId,
    }));
  },
  async report(device: Device, taskId: string, update) {
    return parseReport(await rpc("ocade_device_report_task", {
      p_device_id: device.deviceId,
      p_user_id: device.userId,
      p_task_id: taskId,
      p_status: update.status,
      p_reason: update.reason ?? null,
      p_result: update.result ?? null,
    }));
  },
  async appendProgress(device: Device, event) {
    return parseProgress(await rpc("ocade_device_append_task_event", {
      p_device_id: device.deviceId,
      p_user_id: device.userId,
      p_task_id: event.taskId,
      p_seq: event.seq,
      p_kind: event.kind,
      p_text: event.text,
    }));
  },
}));
