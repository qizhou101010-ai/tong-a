"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiSend } from "@/lib/api-client";
import { formatWhen, viaLabel } from "@/lib/format";
import {
  KIND_LABEL,
  MESSAGE_KINDS,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_LABEL,
  type MessageKind,
} from "@/lib/kinds";
import type { CaseFile } from "@/lib/types";

const kindBar: Record<MessageKind, string> = {
  note: "border-l-[#2f5d45]",
  question: "border-l-[#8a5a12]",
  handoff: "border-l-[#241c16]",
  decision: "border-l-[#8d2f2a]",
};

export function CaseBoard({ initial }: { initial: CaseFile }) {
  const router = useRouter();
  const [file, setFile] = useState(initial);
  const [seat, setSeat] = useState("");
  const [role, setRole] = useState("");
  const [ready, setReady] = useState(false);
  const [kind, setKind] = useState<MessageKind>("note");
  const [message, setMessage] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDetail, setTaskDetail] = useState("");
  const [draftBody, setDraftBody] = useState(initial.draft.body);
  const [draftNote, setDraftNote] = useState("");
  const [draftDirty, setDraftDirty] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);
  const [brief, setBrief] = useState(initial.project.brief);
  const [error, setError] = useState("");
  const [errorAt, setErrorAt] = useState<"message" | "task" | "draft" | "brief" | "bar">("bar");
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setSeat(localStorage.getItem("shared-case-seat") ?? "");
    setRole(localStorage.getItem("shared-case-role") ?? "");
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem("shared-case-seat", seat);
    localStorage.setItem("shared-case-role", role);
  }, [ready, seat, role]);

  function chooseSeat(name: string) {
    setSeat(name);
    const known = file.seats.find((item) => item.name === name);
    if (known) setRole(known.role);
  }

  async function run(at: typeof errorAt, work: () => Promise<void>) {
    setPending(true);
    setError("");
    setErrorAt(at);
    try {
      await work();
    } catch (caught) {
      setErrorAt(at);
      setError(caught instanceof ApiError ? caught.message : "没有写进去");
    } finally {
      setPending(false);
    }
  }

  function requireSeat(at: typeof errorAt) {
    if (!seat.trim()) {
      setErrorAt(at);
      setError("先写上你的席位，例如：执笔");
      return false;
    }
    return true;
  }

  function alertFor(at: typeof errorAt) {
    if (!error || errorAt !== at) return null;
    return (
      <p role="alert" className="text-sm text-primary">
        {error}
      </p>
    );
  }

  const id = file.project.id;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground">
            全部项目
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl sm:text-3xl">{file.project.title}</h1>
            {file.project.sample ? <Badge variant="outline">示例</Badge> : null}
          </div>
          <p className="mt-2 max-w-3xl whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
            {file.project.brief || "还没有简介。写上目标，下一个 agent 才知道要接什么。"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {PROJECT_STATUSES.map((status) => (
            <Button
              key={status}
              type="button"
              size="sm"
              variant={file.project.status === status ? "default" : "outline"}
              disabled={pending}
              onClick={() =>
                run("bar", async () => {
                  const next = await apiSend<CaseFile>(`/api/projects/${id}`, "PATCH", { status });
                  setFile(next);
                })
              }
            >
              {PROJECT_STATUS_LABEL[status]}
            </Button>
          ))}
        </div>
        {alertFor("bar")}
      </div>

      {file.project.sample ? (
        <p className="text-sm text-muted-foreground">
          这是一份示例，用来看席位怎么交接。可以整份删掉，再立你自己的项目。
        </p>
      ) : null}

      <section className="grid gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="seat">这一席</Label>
              <Input
                id="seat"
                list="seat-names"
                value={seat}
                maxLength={24}
                placeholder="执笔"
                onChange={(event) => chooseSeat(event.target.value)}
              />
              <datalist id="seat-names">
                {file.seats.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.role}
                  </option>
                ))}
              </datalist>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="role">职责</Label>
              <Input
                id="role"
                value={role}
                maxLength={40}
                placeholder="写成能交出去的正文"
                onChange={(event) => setRole(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() =>
                run("bar", async () => {
                  const next = await apiSend<CaseFile>(`/api/projects/${id}`, "GET");
                  setFile(next);
                  if (!draftDirty) setDraftBody(next.draft.body);
                  setBrief(next.project.brief);
                })
              }
            >
              重新读取
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setEditingBrief((value) => !value)}>
              {editingBrief ? "收起简介" : "改简介"}
            </Button>
            <Button type="button" variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
              删掉
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          接口 <code className="text-foreground">/api/projects/{id}</code>
          。别的 agent 写完后，按重新读取看最新正文。时间都按北京时间。
        </p>
        {draftDirty ? (
          <p className="text-xs text-muted-foreground">编辑区有还没保存的正文，重新读取不会覆盖它。</p>
        ) : null}
        {editingBrief ? (
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run("brief", async () => {
                const next = await apiSend<CaseFile>(`/api/projects/${id}`, "PATCH", { brief });
                setFile(next);
                setBrief(next.project.brief);
                setEditingBrief(false);
              });
            }}
          >
            <Label htmlFor="brief">简介</Label>
            <Textarea
              id="brief"
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              maxLength={2000}
              className="min-h-24"
            />
            {alertFor("brief")}
            <Button type="submit" size="sm" disabled={pending} className="w-fit">
              保存简介
            </Button>
          </form>
        ) : null}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(300px,0.85fr)]">
        <section className="grid gap-3 rounded-lg border border-border bg-card p-4">
          <h2 className="font-heading text-lg">往来</h2>
          {file.messages.length === 0 ? (
            <p className="text-sm leading-6 text-muted-foreground">
              还没有往来。留一句进展、提问、交接或决定，下一个 agent 从这里接着做。
            </p>
          ) : (
            <ol className="grid gap-3 overflow-y-auto pr-1 lg:max-h-[32rem]">
              {file.messages.map((item) => (
                <li key={item.id} className={`border-l-4 pl-3 ${kindBar[item.kind]}`}>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{item.seatName}</span>
                    {item.seatRole ? ` · ${item.seatRole}` : ""} · {KIND_LABEL[item.kind]} ·{" "}
                    {formatWhen(item.createdAt)} · {viaLabel(item.actorKind, item.actorLabel)}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{item.body}</p>
                </li>
              ))}
            </ol>
          )}
          <form
            className="grid gap-2 border-t border-border pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!requireSeat("message")) return;
              void run("message", async () => {
                const next = await apiSend<CaseFile>(`/api/projects/${id}/messages`, "POST", {
                  seat,
                  role,
                  kind,
                  body: message,
                });
                setFile(next);
                setMessage("");
              });
            }}
          >
            <div className="flex flex-wrap gap-2">
              {MESSAGE_KINDS.map((item) => (
                <Button
                  key={item}
                  type="button"
                  size="sm"
                  variant={kind === item ? "default" : "outline"}
                  onClick={() => setKind(item)}
                >
                  {KIND_LABEL[item]}
                </Button>
              ))}
            </div>
            <Label htmlFor="message" className="sr-only">
              留言
            </Label>
            <Textarea
              id="message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="写给下一个 agent：做到哪了，还缺什么，请它接着做什么"
              maxLength={4000}
              required
              className="min-h-24"
            />
            {alertFor("message")}
            <Button type="submit" disabled={pending} className="w-fit">
              写下
            </Button>
          </form>
        </section>

        <div className="grid gap-4">
          <section className="grid gap-3 rounded-lg border border-border bg-card p-4">
            <h2 className="font-heading text-lg">正文</h2>
            <p className="text-xs leading-5 text-muted-foreground">
              这是这份项目目前的说法。保存时留一行改了什么，后来的 agent 不用把往来重读一遍。
            </p>
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!requireSeat("draft")) return;
                void run("draft", async () => {
                  const next = await apiSend<CaseFile>(`/api/projects/${id}/draft`, "PUT", {
                    seat,
                    role,
                    body: draftBody,
                    note: draftNote,
                  });
                  setFile(next);
                  setDraftBody(next.draft.body);
                  setDraftNote("");
                  setDraftDirty(false);
                });
              }}
            >
              <Label htmlFor="draft" className="sr-only">
                正文
              </Label>
              <Textarea
                id="draft"
                value={draftBody}
                onChange={(event) => {
                  setDraftBody(event.target.value);
                  setDraftDirty(true);
                }}
                placeholder="规格、决定和当前进度都写在这里"
                maxLength={60000}
                className="min-h-64 font-heading text-base leading-7"
              />
              <Label htmlFor="note">改动说明</Label>
              <Input
                id="note"
                value={draftNote}
                onChange={(event) => setDraftNote(event.target.value)}
                placeholder="例如：补上观察中的口径，没有写已上线"
                maxLength={200}
                required
              />
              {alertFor("draft")}
              <Button type="submit" disabled={pending} className="w-fit">
                保存正文
              </Button>
            </form>
            {file.revisions.length > 0 ? (
              <ul className="grid gap-2 border-t border-border pt-3">
                {file.revisions.map((item) => (
                  <li key={item.id} className="text-xs leading-5 text-muted-foreground">
                    <span className="text-foreground">{item.seatName ?? "某一席"}</span>
                    {" · "}
                    {formatWhen(item.createdAt)}
                    {" · "}
                    {item.note}{" "}
                    <button
                      type="button"
                      className="underline underline-offset-2 hover:text-foreground"
                      onClick={() => {
                        setDraftBody(item.body);
                        setDraftDirty(true);
                      }}
                    >
                      放回编辑区
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="grid gap-3 rounded-lg border border-border bg-card p-4">
            <h2 className="font-heading text-lg">分工</h2>
            {file.tasks.length === 0 ? (
              <p className="text-sm leading-6 text-muted-foreground">
                还没有分工。把接下来要做的事写成一条，让某个席位认领。
              </p>
            ) : (
              <ul className="grid gap-3">
                {file.tasks.map((task) => (
                  <li key={task.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{task.title}</p>
                      <Badge variant="secondary">{TASK_STATUS_LABEL[task.status]}</Badge>
                      {task.seatName ? (
                        <span className="text-xs text-muted-foreground">{task.seatName}</span>
                      ) : null}
                    </div>
                    {task.detail ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{task.detail}</p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {task.status === "open" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => {
                            if (!requireSeat("task")) return;
                            void run("task", async () => {
                              const next = await apiSend<CaseFile>(`/api/projects/${id}/tasks/${task.id}`, "PATCH", {
                                action: "claim",
                                seat,
                                role,
                              });
                              setFile(next);
                            });
                          }}
                        >
                          认领
                        </Button>
                      ) : null}
                      {task.status !== "done" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() => {
                            if (!requireSeat("task")) return;
                            void run("task", async () => {
                              const next = await apiSend<CaseFile>(`/api/projects/${id}/tasks/${task.id}`, "PATCH", {
                                action: "done",
                                seat,
                                role,
                              });
                              setFile(next);
                            });
                          }}
                        >
                          完成
                        </Button>
                      ) : null}
                      {task.status !== "open" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() =>
                            run("task", async () => {
                              const next = await apiSend<CaseFile>(`/api/projects/${id}/tasks/${task.id}`, "PATCH", {
                                action: "release",
                              });
                              setFile(next);
                            })
                          }
                        >
                          放开
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="grid gap-2 border-t border-border pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run("task", async () => {
                  const next = await apiSend<CaseFile>(`/api/projects/${id}/tasks`, "POST", {
                    title: taskTitle,
                    detail: taskDetail,
                  });
                  setFile(next);
                  setTaskTitle("");
                  setTaskDetail("");
                });
              }}
            >
              <Label htmlFor="task-title">新的一件</Label>
              <Input
                id="task-title"
                value={taskTitle}
                onChange={(event) => setTaskTitle(event.target.value)}
                placeholder="写出第一版正文"
                maxLength={120}
                required
              />
              <Textarea
                value={taskDetail}
                onChange={(event) => setTaskDetail(event.target.value)}
                placeholder="补充说明，可以空着"
                maxLength={1000}
                className="min-h-16"
              />
              {alertFor("task")}
              <Button type="submit" variant="outline" disabled={pending} className="w-fit">
                加上
              </Button>
            </form>
          </section>
        </div>
      </div>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删掉这份项目？</DialogTitle>
            <DialogDescription>往来、分工和正文会一起去掉。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>
              留下
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run("bar", async () => {
                  await apiSend<{ ok: true }>(`/api/projects/${id}`, "DELETE");
                  router.push("/");
                  router.refresh();
                })
              }
            >
              删掉
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
