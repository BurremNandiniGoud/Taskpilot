import type { AgentTaskCore } from "../shared/agent-contracts";
import type { TaskState } from "../shared/types";
import { readTask } from "../storage/storage";
import {
  answerRequirement,
  approveTask,
  cancelTask,
  chooseDecisionOption,
  continueTask,
  focusTaskTab,
  onBookingTabRemoved,
  onBookingTabUpdated,
  startTask,
} from "./task-manager";

export interface TaskAdapter<TTask extends AgentTaskCore = AgentTaskCore> {
  readonly id: string;
  startTask(instruction: string, screenshotConsent?: boolean): Promise<TTask>;
  answerRequirement(answer: string): Promise<TTask>;
  approveTask(autoSelectForTask?: string): Promise<TTask>;
  continueTask(autoSelectForTask?: string): Promise<TTask>;
  chooseDecisionOption(optionId: string): Promise<TTask>;
  cancelTask(): Promise<TTask>;
  focusTaskTab(): Promise<void>;
  onTabUpdated?(tabId: number, status: string): Promise<void>;
  onTabRemoved?(tabId: number): Promise<void>;
}

const bookMyShowAdapter: TaskAdapter<TaskState> = {
  id: "bookmyshow",
  startTask,
  answerRequirement,
  approveTask,
  continueTask,
  chooseDecisionOption,
  cancelTask,
  focusTaskTab,
  onTabUpdated: onBookingTabUpdated,
  onTabRemoved: onBookingTabRemoved,
};

const adapters: ReadonlyMap<string, TaskAdapter<TaskState>> = new Map([
  [bookMyShowAdapter.id, bookMyShowAdapter],
]);

export function getTaskAdapter(adapterId: string): TaskAdapter<TaskState> {
  const adapter = adapters.get(adapterId);
  if (!adapter) throw new Error(`The requested task adapter is not available: ${adapterId}`);
  return adapter;
}

export async function getCurrentTaskAdapter(): Promise<TaskAdapter<TaskState>> {
  const task = await readTask();
  if (!task) throw new Error("There is no active task.");
  return getTaskAdapter(task.adapterId);
}
