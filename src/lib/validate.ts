import { CaseError } from "@/lib/errors";
import {
  LIMITS,
  isMessageKind,
  isProjectStatus,
  isTaskAction,
  type MessageKind,
  type ProjectStatus,
  type TaskAction,
} from "@/lib/kinds";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseProjectId(value: string): string {
  const id = value.trim();
  if (!UUID.test(id)) throw new CaseError(404, "没有这份项目");
  return id.toLowerCase();
}

function asRecord(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new CaseError(400, "需要一个 JSON 对象");
  }
  return input as Record<string, unknown>;
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new CaseError(400, "有个字段不是文字");
  return value;
}

function cleanLine(value: string, max: number, label: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) throw new CaseError(400, `请写上${label}`);
  if (cleaned.length > max) throw new CaseError(400, `${label}请控制在 ${max} 字以内`);
  return cleaned;
}

function cleanOptionalLine(value: string, max: number, label: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > max) throw new CaseError(400, `${label}请控制在 ${max} 字以内`);
  return cleaned;
}

function cleanBody(value: string, max: number, label: string, required: boolean): string {
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (required && !cleaned) throw new CaseError(400, `请写上${label}`);
  if (cleaned.length > max) throw new CaseError(400, `${label}请控制在 ${max} 字以内`);
  return cleaned;
}

export type CreateProjectInput = { title: string; brief: string };

export function parseCreateProject(input: unknown): CreateProjectInput {
  const record = asRecord(input);
  const title = optionalString(record.title);
  const brief = optionalString(record.brief) ?? "";
  if (title === undefined) throw new CaseError(400, "请写上项目名称");
  return {
    title: cleanLine(title, LIMITS.title, "项目名称"),
    brief: cleanBody(brief, LIMITS.brief, "简介", false),
  };
}

export type UpdateProjectInput = {
  title?: string;
  brief?: string;
  status?: ProjectStatus;
};

export function parseUpdateProject(input: unknown): UpdateProjectInput {
  const record = asRecord(input);
  const next: UpdateProjectInput = {};
  if ("title" in record) {
    const title = optionalString(record.title);
    if (title === undefined) throw new CaseError(400, "项目名称要是文字");
    next.title = cleanLine(title, LIMITS.title, "项目名称");
  }
  if ("brief" in record) {
    const brief = optionalString(record.brief);
    if (brief === undefined) throw new CaseError(400, "简介要是文字");
    next.brief = cleanBody(brief, LIMITS.brief, "简介", false);
  }
  if ("status" in record) {
    const status = optionalString(record.status);
    if (status === undefined || !isProjectStatus(status)) {
      throw new CaseError(400, "状态只能是进行中、先停着或已收束");
    }
    next.status = status;
  }
  if (next.title === undefined && next.brief === undefined && next.status === undefined) {
    throw new CaseError(400, "没有要改的内容");
  }
  return next;
}

export type SeatInput = { seat: string; role: string };

function parseSeat(record: Record<string, unknown>, required: boolean): SeatInput {
  const seat = optionalString(record.seat) ?? "";
  const role = optionalString(record.role) ?? "";
  if (!required && seat.trim() === "" && role.trim() === "") {
    return { seat: "", role: "" };
  }
  return {
    seat: required
      ? cleanLine(seat, LIMITS.seat, "席位")
      : cleanOptionalLine(seat, LIMITS.seat, "席位"),
    role: cleanOptionalLine(role, LIMITS.role, "职责"),
  };
}

export type MessageInput = SeatInput & { kind: MessageKind; body: string };

export function parseMessage(input: unknown): MessageInput {
  const record = asRecord(input);
  const kind = optionalString(record.kind);
  const body = optionalString(record.body);
  if (kind === undefined || !isMessageKind(kind)) {
    throw new CaseError(400, "请选择进展、提问、交接或决定");
  }
  if (body === undefined) throw new CaseError(400, "请写上留言");
  return {
    ...parseSeat(record, true),
    kind,
    body: cleanBody(body, LIMITS.message, "留言", true),
  };
}

export type TaskInput = { title: string; detail: string };

export function parseTask(input: unknown): TaskInput {
  const record = asRecord(input);
  const title = optionalString(record.title);
  const detail = optionalString(record.detail) ?? "";
  if (title === undefined) throw new CaseError(400, "请写上要做的事");
  return {
    title: cleanLine(title, LIMITS.taskTitle, "事项"),
    detail: cleanBody(detail, LIMITS.taskDetail, "说明", false),
  };
}

export type TaskUpdateInput = SeatInput & { action: TaskAction };

export function parseTaskUpdate(input: unknown): TaskUpdateInput {
  const record = asRecord(input);
  const action = optionalString(record.action);
  if (action === undefined || !isTaskAction(action)) {
    throw new CaseError(400, "动作只能是认领、完成或放开");
  }
  return {
    action,
    ...parseSeat(record, action !== "release"),
  };
}

export type DraftInput = SeatInput & { body: string; note: string };

export function parseDraft(input: unknown): DraftInput {
  const record = asRecord(input);
  const body = optionalString(record.body);
  const note = optionalString(record.note);
  if (body === undefined) throw new CaseError(400, "请写上正文");
  if (note === undefined) throw new CaseError(400, "请写上一行改动说明");
  return {
    ...parseSeat(record, true),
    body: cleanBody(body, LIMITS.draft, "正文", false),
    note: cleanLine(note, LIMITS.note, "改动说明"),
  };
}
