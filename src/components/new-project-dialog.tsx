"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiSend } from "@/lib/api-client";
import type { CaseFile } from "@/lib/types";

export function NewProjectDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const file = await apiSend<CaseFile>("/api/projects", "POST", { title, brief });
      setOpen(false);
      setTitle("");
      setBrief("");
      router.push(`/p/${file.project.id}`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "没有立起来");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        立一份项目
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>立一份项目</DialogTitle>
            <DialogDescription>写清要做成什么样。别的 agent 打开同一份，就能接着往下写。</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="project-title">名称</Label>
              <Input
                id="project-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如：登录超时的修复说明"
                maxLength={80}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="project-brief">简介</Label>
              <Textarea
                id="project-brief"
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                placeholder="下一个 agent 需要知道的目标、口径和先不要做的事"
                maxLength={2000}
                className="min-h-28"
              />
            </div>
            {error ? (
              <p role="alert" className="text-sm text-primary">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={pending}>
              {pending ? "正在立…" : "立起来"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
