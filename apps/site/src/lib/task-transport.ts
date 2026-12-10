import {
  FUNCTION_DEVICE_TASKS,
  TASK_CAPABILITY,
  type ControlTaskRequest,
  type StartTaskRequest,
  type StartTaskResponse,
  type TaskControlAction,
} from "./contracts";
import { callEdge, EdgeError, type EdgeTarget } from "./edge";
import type { TaskEvent, TaskMode, TaskRunMode } from "./task-state";

/**
 * Browser side of the signed-in task routes on ocade-device-tasks:
 *   POST {functionsBase}/ocade-device-tasks/start    body { device_id, capability, prompt } -> { id, status }
 *   POST {functionsBase}/ocade-device-tasks/control  body { task_id, action }
 * Both carry the signed-in user's access token as the bearer. The functions base is the
 * project URL the site already has (edgeTargetFrom), so no extra configuration exists.
 *
 * Every failure leaves this module as a TaskTransportError whose message is written for
 * the user. Server text is never passed through: only the enumerated `error` code and the
 * HTTP status decide the message.
 */

export type TaskControl = "stop" | "pause" | "resume" | "takeOver";

export interface StartTaskInput {
  deviceId: string;
  instruction: string;
  mode: TaskMode;
  runMode: TaskRunMode;
}

export interface TaskTransport {
  start(input: StartTaskInput): Promise<{ taskId: string }>;
  control(taskId: string, control: TaskControl): Promise<void>;
  /** Returns an unsubscribe function. No event-stream contract exists yet, so this is a no-op. */
  subscribe(taskId: string, onEvent: (event: TaskEvent) => void): () => void;
}

export interface TaskTransportOptions {
  /** Null when this build or this origin cannot reach the functions. */
  target: EdgeTarget | null;
  /** The signed-in user's access token, or null when nobody is signed in. */
  getAccessToken: () => Promise<string | null>;
}

export class TaskTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskTransportError";
  }
}

export const NOT_SIGNED_IN_MESSAGE = "Sign in to start or control tasks.";
export const NOT_AVAILABLE_MESSAGE = "Tasks are not available from this page. Open the site at its own address to use them.";
export const SESSION_EXPIRED_MESSAGE = "Your sign-in has expired. Sign in again to continue.";
export const FORBIDDEN_MESSAGE = "This task belongs to another account, so you cannot change it here.";
export const NETWORK_MESSAGE = "Could not reach the task service. Check your connection and try again.";
export const UNEXPECTED_ANSWER_MESSAGE = "The task service returned an unexpected answer. Try again.";
export const GENERIC_FAILURE_MESSAGE = "The task service could not complete that. Try again.";
export const INVALID_TASK_ID_MESSAGE = "This task id is not valid. Start the task again.";

/** Wire names of the control actions. The page's camelCase takeOver is take_over on the wire. */
const CONTROL_ACTION: Readonly<Record<TaskControl, TaskControlAction>> = {
  stop: "stop",
  pause: "pause",
  resume: "resume",
  takeOver: "take_over",
};

/** Messages for the enumerated `error` codes of the device-task routes. */
const CODE_MESSAGES: Readonly<Record<string, string>> = {
  invalid_transition: "That action does not apply to this task's current state.",
  status_locked: "This task has already been stopped or taken over, so it cannot change.",
  task_not_found: "That task no longer exists.",
  device_not_found: "That computer is not on your account. Pick another one.",
  device_revoked: "That computer was disconnected. Connect it again or pick another one.",
  invalid_device: "Pick a computer before you send.",
  invalid_prompt: "The instruction is empty or too long. Shorten it and try again.",
};

const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function messageForEdgeError(err: EdgeError): string {
  if (err.status === 401) return SESSION_EXPIRED_MESSAGE;
  if (err.status === 403) return FORBIDDEN_MESSAGE;
  return CODE_MESSAGES[err.code] ?? GENERIC_FAILURE_MESSAGE;
}

/** Maps any failure to the message the page shows. Unknown errors are network failures. */
export function userMessageFor(err: unknown): string {
  if (err instanceof TaskTransportError) return err.message;
  if (err instanceof EdgeError) return messageForEdgeError(err);
  return NETWORK_MESSAGE;
}

export function createTaskTransport(options: TaskTransportOptions): TaskTransport {
  /** Runs one call and turns any failure into a TaskTransportError with the user's message. */
  async function run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof TaskTransportError) throw err;
      throw new TaskTransportError(userMessageFor(err));
    }
  }

  /** Resolves the target and the bearer before any request is built. No token means no request. */
  async function prepare(): Promise<{ target: EdgeTarget; bearer: string }> {
    if (!options.target) throw new TaskTransportError(NOT_AVAILABLE_MESSAGE);
    const bearer = await options.getAccessToken();
    if (!bearer) throw new TaskTransportError(NOT_SIGNED_IN_MESSAGE);
    return { target: options.target, bearer };
  }

  return {
    start(input) {
      return run(async () => {
        const { target, bearer } = await prepare();
        const body: StartTaskRequest = {
          device_id: input.deviceId,
          capability: TASK_CAPABILITY,
          prompt: input.instruction,
        };
        const answer = await callEdge<StartTaskResponse>(target, FUNCTION_DEVICE_TASKS, {
          path: "/start",
          body,
          bearer,
        });
        if (typeof answer.id !== "string" || !TASK_ID.test(answer.id)) {
          throw new TaskTransportError(UNEXPECTED_ANSWER_MESSAGE);
        }
        return { taskId: answer.id };
      });
    },

    control(taskId, control) {
      return run(async () => {
        if (!TASK_ID.test(taskId)) throw new TaskTransportError(INVALID_TASK_ID_MESSAGE);
        const { target, bearer } = await prepare();
        const body: ControlTaskRequest = { task_id: taskId, action: CONTROL_ACTION[control] };
        await callEdge<unknown>(target, FUNCTION_DEVICE_TASKS, { path: "/control", body, bearer });
      });
    },

    subscribe() {
      return () => undefined;
    },
  };
}
