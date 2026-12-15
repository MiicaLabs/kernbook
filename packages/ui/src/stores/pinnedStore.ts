import { useSyncExternalStore } from "react";
import type { BackgroundTaskEvent, BackgroundTaskState } from "../ports";

export const LOG_LIMIT = 500;

export interface TaskSnapshot {
  state: BackgroundTaskState;
  /** Local ports the task listens on, ascending. */
  ports: number[];
  logs: { stream: "stdout" | "stderr"; text: string }[];
}

const STOPPED: TaskSnapshot = { state: { state: "stopped" }, ports: [], logs: [] };

export const taskKey = (notebookPath: string, cellId: string) => `${notebookPath}::${cellId}`;

export const isPort = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 65535;

const tasks = new Map<string, TaskSnapshot>();
const listeners = new Set<() => void>();
let version = 0;

const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};

const withPorts = (current: number[], extra: unknown[]) =>
  [...new Set([...current, ...extra.filter(isPort)])].sort((a, b) => a - b);

/** Folds one backend event into the task's snapshot; snapshots are replaced, never mutated. */
export function applyTaskEvent(key: string, event: BackgroundTaskEvent) {
  const prev = tasks.get(key) ?? STOPPED;
  let next = prev;
  if (event.type === "state_changed") {
    const { state } = event;
    // Ports belong to one run: a running state adds the ones the backend knows, any other state but stopping drops them.
    const ports =
      state.state === "running" ? withPorts(prev.ports, state.ports) : state.state === "stopping" ? prev.ports : [];
    next = { ...prev, state, ports };
  } else if (event.type === "log_batch") {
    next = { ...prev, logs: [...prev.logs, ...event.lines].slice(-LOG_LIMIT) };
  } else if (event.type === "port_detected") {
    next = { ...prev, ports: withPorts(prev.ports, [event.port]) };
  } else if (event.type === "exited") {
    const failed = event.code !== null && event.code !== 0;
    next = {
      ...prev,
      ports: [],
      state: failed ? { state: "failed", message: `Exited with code ${event.code}` } : { state: "stopped" },
    };
  }
  tasks.set(key, next);
  emit();
}

export function getTask(key: string): TaskSnapshot {
  return tasks.get(key) ?? STOPPED;
}

export function clearTask(key: string) {
  if (tasks.delete(key)) emit();
}

/** Forgets every task; used when a notebook closes and in tests. */
export function resetTasks() {
  tasks.clear();
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useTask(key: string): TaskSnapshot {
  return useSyncExternalStore(subscribe, () => getTask(key));
}

/** Snapshot of the given cells, keyed by cell id, re-read whenever any task changes. */
export function useTasksByCell(notebookPath: string, cellIds: string[]): Record<string, TaskSnapshot> {
  useSyncExternalStore(subscribe, () => version);
  return Object.fromEntries(cellIds.map((id) => [id, getTask(taskKey(notebookPath, id))]));
}
