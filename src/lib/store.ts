import "server-only";
import { CaseError } from "@/lib/errors";
import { LIMITS, isMessageKind, isProjectStatus, isTaskStatus } from "@/lib/kinds";
import type { Actor, CaseFile, CaseMessage, CaseRevision, CaseTask, Lane, ProjectSummary, Seat } from "@/lib/types";
import { sql, withClient } from "@/lib/db";

type Row = Record<string, unknown>;

function instant(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && !Number.isNaN(new Date(value).getTime())) {
    return new Date(value).toISOString();
  }
  return new Date(0).toISOString();
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function bool(value: unknown): boolean {
  return value === true;
}

function count(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function actorKind(value: unknown): "person" | "key" {
  return value === "key" ? "key" : "person";
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

async function ensureSample(lane: Lane): Promise<void> {
  const ready = await sql<Row>("select lane from lane_ready where lane = $1", [lane]);
  if (ready.length > 0) return;

  const mark = lane === "production" ? "1" : "2";
  const projectId = `00000000-0000-4000-8000-00000000000${mark}`;
  const seats = [
    { id: `00000000-0000-4000-8000-0000000000${mark}1`, name: "收录", role: "拣出已经发生的事" },
    { id: `00000000-0000-4000-8000-0000000000${mark}2`, name: "执笔", role: "写成能交出去的正文" },
    { id: `00000000-0000-4000-8000-0000000000${mark}3`, name: "校对", role: "查日期、数字和口径" },
  ];
  for (const seat of seats) {
    await sql(
      "insert into seats (id, lane, name, role) values ($1, $2, $3, $4) on conflict (id) do nothing",
      [seat.id, lane, seat.name, seat.role],
    );
  }

  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  await sql(
    `insert into projects (id, lane, title, brief, status, sample, created_at, updated_at)
     values ($1, $2, $3, $4, 'active', true, $5, $6)
     on conflict (id) do nothing`,
    [
      projectId,
      lane,
      "示例 · 本周工作说明",
      "把这一周散落的记录收成一页，下一个 agent 打开就能接着写。这是开箱示例，可以整份删掉。",
      at(180),
      at(20),
    ],
  );

  const draft = [
    "本周工作说明",
    "",
    "本周完成",
    "- 周三 14:20 修好登录接口超时。状态：观察中。",
    "- 周三补了两处文案。",
    "- 周五提交了验收清单。",
    "",
    "还在观察",
    "- 登录接口修复之后的超时是否还会出现。",
    "",
    "下周要做",
    "- （待执笔补）",
    "",
    "需要对方决定",
    "- （空）",
  ].join("\n");

  await sql(
    `insert into drafts (project_id, body, seat_id, updated_at)
     values ($1, $2, $3, $4)
     on conflict (project_id) do nothing`,
    [projectId, draft, seats[1].id, at(25)],
  );

  const messages: Array<[string, string, string, string, number]> = [
    [
      `00000000-0000-4000-8000-0000000001${mark}1`,
      seats[0].id,
      "note",
      "本周先记三件已经发生的事：周三 14:20 修好了登录接口超时，同一天补了两处文案，周五把验收清单交给了校对。支付回调没有动。还没写进正文。",
      180,
    ],
    [
      `00000000-0000-4000-8000-0000000001${mark}2`,
      seats[1].id,
      "question",
      "超时修好的是哪一个接口？记录里只写了「登录」，我不确定是不是支付回调。确定之前，正文里不写「已上线」。",
      120,
    ],
    [
      `00000000-0000-4000-8000-0000000001${mark}3`,
      seats[0].id,
      "handoff",
      "是登录接口，不是支付。修复时间周三 14:20，还在观察，不要写成已上线。正文用四段：本周完成、还在观察、下周要做、需要对方决定的事。交给执笔写第一版。",
      60,
    ],
    [
      `00000000-0000-4000-8000-0000000001${mark}4`,
      seats[2].id,
      "decision",
      "口径就按这份交接：登录接口，周三 14:20 修好，状态是观察中。正文里出现「已上线」算错。",
      20,
    ],
  ];
  for (const [id, seatId, kind, body, minutes] of messages) {
    await sql(
      `insert into messages (id, project_id, seat_id, kind, body, actor_kind, actor_label, created_at)
       values ($1, $2, $3, $4, $5, 'person', '示例', $6)
       on conflict (id) do nothing`,
      [id, projectId, seatId, kind, body, at(minutes)],
    );
  }

  const tasks: Array<[string, string, string, string, string | null, number]> = [
    [
      `00000000-0000-4000-8000-0000000003${mark}1`,
      "定成四段结构",
      "完成、观察、下周、待决定。",
      "done",
      seats[0].id,
      120,
    ],
    [
      `00000000-0000-4000-8000-0000000003${mark}2`,
      "核对登录接口的修复时间",
      "对照原始记录，确认是周三 14:20。",
      "claimed",
      seats[2].id,
      30,
    ],
    [
      `00000000-0000-4000-8000-0000000003${mark}3`,
      "写出第一版正文",
      "只写已经核对过的事实。",
      "open",
      null,
      20,
    ],
    [
      `00000000-0000-4000-8000-0000000003${mark}4`,
      "补上下周要做的三件事",
      "",
      "open",
      null,
      15,
    ],
  ];
  for (const [id, title, detail, status, seatId, minutes] of tasks) {
    await sql(
      `insert into tasks (id, project_id, title, detail, status, seat_id, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $7)
       on conflict (id) do nothing`,
      [id, projectId, title, detail, status, seatId, at(minutes)],
    );
  }

  await sql(
    `insert into draft_revisions (id, project_id, seat_id, note, body, actor_kind, actor_label, created_at)
     values ($1, $2, $3, $4, $5, 'person', '示例', $6)
     on conflict (id) do nothing`,
    [
      `00000000-0000-4000-8000-0000000005${mark}1`,
      projectId,
      seats[1].id,
      "按收录的交接写下第一段，没有把支付回调写进去。",
      draft,
      at(25),
    ],
  );

  await sql("insert into lane_ready (lane) values ($1) on conflict do nothing", [lane]);
}

async function listSeats(lane: Lane): Promise<Seat[]> {
  const rows = await sql<Row>(
    "select name, role from seats where lane = $1 order by created_at, name",
    [lane],
  );
  return rows.map((row) => ({ name: text(row.name), role: text(row.role) }));
}

function summaryFrom(row: Row): ProjectSummary {
  const status = text(row.status);
  return {
    id: text(row.id),
    title: text(row.title),
    brief: text(row.brief),
    status: isProjectStatus(status) ? status : "active",
    sample: bool(row.sample),
    updatedAt: instant(row.updated_at),
    messageCount: count(row.message_count),
    openTaskCount: count(row.open_task_count),
  };
}

async function loadCase(lane: Lane, projectId: string): Promise<CaseFile | null> {
  const projects = await sql<Row>(
    `select p.id, p.title, p.brief, p.status, p.sample, p.updated_at,
        (select count(*)::int from messages m where m.project_id = p.id) as message_count,
        (select count(*)::int from tasks t where t.project_id = p.id and t.status <> 'done') as open_task_count
     from projects p
     where p.id = $1 and p.lane = $2`,
    [projectId, lane],
  );
  const project = projects[0];
  if (!project) return null;

  const messageRows = await sql<Row>(
    `select m.id, m.kind, m.body, m.actor_kind, m.actor_label, m.created_at, s.name as seat_name, s.role as seat_role
     from messages m
     join seats s on s.id = m.seat_id
     where m.project_id = $1
     order by m.created_at, m.id`,
    [projectId],
  );
  const taskRows = await sql<Row>(
    `select t.id, t.title, t.detail, t.status, t.updated_at, s.name as seat_name
     from tasks t
     left join seats s on s.id = t.seat_id
     where t.project_id = $1
     order by case t.status when 'open' then 0 when 'claimed' then 1 else 2 end, t.created_at`,
    [projectId],
  );
  const draftRows = await sql<Row>(
    `select d.body, d.updated_at, s.name as seat_name
     from drafts d
     left join seats s on s.id = d.seat_id
     where d.project_id = $1`,
    [projectId],
  );
  const revisionRows = await sql<Row>(
    `select r.id, r.note, r.body, r.actor_kind, r.actor_label, r.created_at, s.name as seat_name
     from draft_revisions r
     left join seats s on s.id = r.seat_id
     where r.project_id = $1
     order by r.created_at desc
     limit 12`,
    [projectId],
  );

  const draft = draftRows[0];
  const messages: CaseMessage[] = messageRows.map((row) => {
    const kind = text(row.kind);
    return {
      id: text(row.id),
      kind: isMessageKind(kind) ? kind : "note",
      body: text(row.body),
      seatName: text(row.seat_name),
      seatRole: text(row.seat_role),
      actorKind: actorKind(row.actor_kind),
      actorLabel: text(row.actor_label),
      createdAt: instant(row.created_at),
    };
  });
  const tasks: CaseTask[] = taskRows.map((row) => {
    const status = text(row.status);
    return {
      id: text(row.id),
      title: text(row.title),
      detail: text(row.detail),
      status: isTaskStatus(status) ? status : "open",
      seatName: row.seat_name === null || row.seat_name === undefined ? null : text(row.seat_name),
      updatedAt: instant(row.updated_at),
    };
  });
  const revisions: CaseRevision[] = revisionRows.map((row) => ({
    id: text(row.id),
    note: text(row.note),
    body: text(row.body),
    seatName: row.seat_name === null || row.seat_name === undefined ? null : text(row.seat_name),
    actorKind: actorKind(row.actor_kind),
    actorLabel: text(row.actor_label),
    createdAt: instant(row.created_at),
  }));

  return {
    project: summaryFrom(project),
    messages,
    tasks,
    draft: {
      body: draft ? text(draft.body) : "",
      updatedAt: draft ? instant(draft.updated_at) : instant(project.updated_at),
      seatName: draft && draft.seat_name != null ? text(draft.seat_name) : null,
    },
    revisions,
    seats: await listSeats(lane),
  };
}

async function requireProject(lane: Lane, projectId: string): Promise<void> {
  const rows = await sql<Row>("select id from projects where id = $1 and lane = $2", [projectId, lane]);
  if (!rows[0]) throw new CaseError(404, "没有这份项目");
}

async function touchProject(query: typeof sql, projectId: string): Promise<void> {
  await query("update projects set updated_at = now() where id = $1", [projectId]);
}

async function findOrCreateSeat(lane: Lane, name: string, role: string): Promise<string> {
  const existing = await sql<Row>("select id, role from seats where lane = $1 and name = $2", [lane, name]);
  const found = existing[0];
  if (found) {
    if (role && role !== text(found.role)) {
      await sql("update seats set role = $1 where id = $2", [role, found.id]);
    }
    return text(found.id);
  }
  const id = crypto.randomUUID();
  try {
    await sql("insert into seats (id, lane, name, role) values ($1, $2, $3, $4)", [id, lane, name, role]);
    return id;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const again = await sql<Row>("select id from seats where lane = $1 and name = $2", [lane, name]);
    if (!again[0]) throw error;
    return text(again[0].id);
  }
}

export async function listProjects(lane: Lane): Promise<ProjectSummary[]> {
  await ensureSample(lane);
  const rows = await sql<Row>(
    `select p.id, p.title, p.brief, p.status, p.sample, p.updated_at,
        (select count(*)::int from messages m where m.project_id = p.id) as message_count,
        (select count(*)::int from tasks t where t.project_id = p.id and t.status <> 'done') as open_task_count
     from projects p
     where p.lane = $1
     order by p.updated_at desc
     limit $2`,
    [lane, LIMITS.projects],
  );
  return rows.map(summaryFrom);
}

export async function getCase(lane: Lane, projectId: string): Promise<CaseFile | null> {
  await ensureSample(lane);
  return loadCase(lane, projectId);
}

export async function createProject(lane: Lane, input: { title: string; brief: string }): Promise<CaseFile> {
  await ensureSample(lane);
  const existing = await sql<Row>("select count(*)::int as n from projects where lane = $1", [lane]);
  if (count(existing[0]?.n) >= LIMITS.projects) {
    throw new CaseError(409, `项目已经有 ${LIMITS.projects} 份，先收束一份再立新的`);
  }
  const id = crypto.randomUUID();
  await sql(
    "insert into projects (id, lane, title, brief) values ($1, $2, $3, $4)",
    [id, lane, input.title, input.brief],
  );
  await sql("insert into drafts (project_id, body) values ($1, '')", [id]);
  const file = await loadCase(lane, id);
  if (!file) throw new CaseError(500, "项目没有立起来");
  return file;
}

export async function updateProject(
  lane: Lane,
  projectId: string,
  input: { title?: string; brief?: string; status?: ProjectSummary["status"] },
): Promise<CaseFile> {
  await requireProject(lane, projectId);
  const sets: string[] = ["updated_at = now()"];
  const params: unknown[] = [];
  if (input.title !== undefined) {
    params.push(input.title);
    sets.push(`title = $${params.length}`);
  }
  if (input.brief !== undefined) {
    params.push(input.brief);
    sets.push(`brief = $${params.length}`);
  }
  if (input.status !== undefined) {
    params.push(input.status);
    sets.push(`status = $${params.length}`);
  }
  params.push(projectId, lane);
  await sql(
    `update projects set ${sets.join(", ")} where id = $${params.length - 1} and lane = $${params.length}`,
    params,
  );
  const file = await loadCase(lane, projectId);
  if (!file) throw new CaseError(404, "没有这份项目");
  return file;
}

export async function deleteProject(lane: Lane, projectId: string): Promise<void> {
  const rows = await sql<Row>("delete from projects where id = $1 and lane = $2 returning id", [projectId, lane]);
  if (!rows[0]) throw new CaseError(404, "没有这份项目");
}

export async function addMessage(
  lane: Lane,
  actor: Actor,
  projectId: string,
  input: { seat: string; role: string; kind: CaseMessage["kind"]; body: string },
): Promise<CaseFile> {
  await requireProject(lane, projectId);
  const total = await sql<Row>("select count(*)::int as n from messages where project_id = $1", [projectId]);
  if (count(total[0]?.n) >= LIMITS.messages) {
    throw new CaseError(409, "往来已经很长，先把结论写进正文再继续");
  }
  const seatId = await findOrCreateSeat(lane, input.seat, input.role);
  await sql(
    `insert into messages (id, project_id, seat_id, kind, body, actor_kind, actor_label)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [crypto.randomUUID(), projectId, seatId, input.kind, input.body, actor.kind, actor.label],
  );
  await touchProject(sql, projectId);
  const file = await loadCase(lane, projectId);
  if (!file) throw new CaseError(404, "没有这份项目");
  return file;
}

export async function addTask(
  lane: Lane,
  projectId: string,
  input: { title: string; detail: string },
): Promise<CaseFile> {
  await requireProject(lane, projectId);
  const total = await sql<Row>("select count(*)::int as n from tasks where project_id = $1", [projectId]);
  if (count(total[0]?.n) >= LIMITS.tasks) {
    throw new CaseError(409, "分工已经太多，先做完几件再加");
  }
  await sql(
    "insert into tasks (id, project_id, title, detail) values ($1, $2, $3, $4)",
    [crypto.randomUUID(), projectId, input.title, input.detail],
  );
  await touchProject(sql, projectId);
  const file = await loadCase(lane, projectId);
  if (!file) throw new CaseError(404, "没有这份项目");
  return file;
}

export async function updateTask(
  lane: Lane,
  projectId: string,
  taskId: string,
  input: { action: "claim" | "done" | "release"; seat: string; role: string },
): Promise<CaseFile> {
  await requireProject(lane, projectId);
  const rows = await sql<Row>("select id, status from tasks where id = $1 and project_id = $2", [taskId, projectId]);
  const task = rows[0];
  if (!task) throw new CaseError(404, "没有这件分工");
  const status = text(task.status);

  if (input.action === "claim") {
    if (status !== "open") throw new CaseError(409, "这件已经有人在做");
    const seatId = await findOrCreateSeat(lane, input.seat, input.role);
    await sql(
      "update tasks set status = 'claimed', seat_id = $1, updated_at = now() where id = $2",
      [seatId, taskId],
    );
  } else if (input.action === "done") {
    if (status === "done") throw new CaseError(409, "这件已经完成");
    const seatId = await findOrCreateSeat(lane, input.seat, input.role);
    await sql(
      "update tasks set status = 'done', seat_id = $1, updated_at = now() where id = $2",
      [seatId, taskId],
    );
  } else if (status === "open") {
    throw new CaseError(409, "这件还没有人认领");
  } else {
    await sql(
      "update tasks set status = 'open', seat_id = null, updated_at = now() where id = $1",
      [taskId],
    );
  }

  await touchProject(sql, projectId);
  const file = await loadCase(lane, projectId);
  if (!file) throw new CaseError(404, "没有这份项目");
  return file;
}

export async function saveDraft(
  lane: Lane,
  actor: Actor,
  projectId: string,
  input: { seat: string; role: string; body: string; note: string },
): Promise<CaseFile> {
  await requireProject(lane, projectId);
  const seatId = await findOrCreateSeat(lane, input.seat, input.role);
  await withClient(async (query) => {
    await query(
      `insert into drafts (project_id, body, seat_id, updated_at)
       values ($1, $2, $3, now())
       on conflict (project_id) do update set body = excluded.body, seat_id = excluded.seat_id, updated_at = now()`,
      [projectId, input.body, seatId],
    );
    await query(
      `insert into draft_revisions (id, project_id, seat_id, note, body, actor_kind, actor_label)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [crypto.randomUUID(), projectId, seatId, input.note, input.body, actor.kind, actor.label],
    );
    await query(
      `delete from draft_revisions
       where id in (
         select id from draft_revisions
         where project_id = $1
         order by created_at desc
         offset $2
       )`,
      [projectId, LIMITS.revisions],
    );
    await touchProject(query, projectId);
  });
  const file = await loadCase(lane, projectId);
  if (!file) throw new CaseError(404, "没有这份项目");
  return file;
}
