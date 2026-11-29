import type { MessageKind, ProjectStatus, TaskStatus } from "@/lib/kinds";

export type Actor = {
  kind: "person" | "key";
  label: string;
};

export type Lane = "production" | "preview";

export type Seat = {
  name: string;
  role: string;
};

export type ProjectSummary = {
  id: string;
  title: string;
  brief: string;
  status: ProjectStatus;
  sample: boolean;
  updatedAt: string;
  messageCount: number;
  openTaskCount: number;
};

export type CaseMessage = {
  id: string;
  kind: MessageKind;
  body: string;
  seatName: string;
  seatRole: string;
  actorKind: "person" | "key";
  actorLabel: string;
  createdAt: string;
};

export type CaseTask = {
  id: string;
  title: string;
  detail: string;
  status: TaskStatus;
  seatName: string | null;
  updatedAt: string;
};

export type CaseRevision = {
  id: string;
  note: string;
  body: string;
  seatName: string | null;
  actorKind: "person" | "key";
  actorLabel: string;
  createdAt: string;
};

export type CaseFile = {
  project: ProjectSummary;
  messages: CaseMessage[];
  tasks: CaseTask[];
  draft: {
    body: string;
    updatedAt: string;
    seatName: string | null;
  };
  revisions: CaseRevision[];
  seats: Seat[];
};
