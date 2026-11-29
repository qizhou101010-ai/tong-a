export const MESSAGE_KINDS = ["note", "question", "handoff", "decision"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

export const KIND_LABEL: Record<MessageKind, string> = {
  note: "进展",
  question: "提问",
  handoff: "交接",
  decision: "决定",
};

export const PROJECT_STATUSES = ["active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  active: "进行中",
  paused: "先停着",
  done: "已收束",
};

export const TASK_STATUSES = ["open", "claimed", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  open: "待认领",
  claimed: "进行中",
  done: "完成",
};

export const TASK_ACTIONS = ["claim", "done", "release"] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];

export const LIMITS = {
  title: 80,
  brief: 2000,
  seat: 24,
  role: 40,
  message: 4000,
  taskTitle: 120,
  taskDetail: 1000,
  draft: 60000,
  note: 200,
  projects: 80,
  messages: 400,
  tasks: 80,
  revisions: 40,
} as const;

export function isMessageKind(value: string): value is MessageKind {
  return (MESSAGE_KINDS as readonly string[]).includes(value);
}

export function isProjectStatus(value: string): value is ProjectStatus {
  return (PROJECT_STATUSES as readonly string[]).includes(value);
}

export function isTaskStatus(value: string): value is TaskStatus {
  return (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTaskAction(value: string): value is TaskAction {
  return (TASK_ACTIONS as readonly string[]).includes(value);
}
