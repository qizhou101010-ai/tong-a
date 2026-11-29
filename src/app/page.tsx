import Link from "next/link";
import { NewProjectDialog } from "@/components/new-project-dialog";
import { Shell, SignedOut } from "@/components/shell";
import { Badge } from "@/components/ui/badge";
import { formatWhen } from "@/lib/format";
import { PROJECT_STATUS_LABEL } from "@/lib/kinds";
import { listProjects } from "@/lib/store";
import { currentIdentity, presentViewer } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const identity = await currentIdentity();
  if (!identity.verified) return <SignedOut />;

  const lane = identity.stage === "preview" ? "preview" : "production";
  const projects = await listProjects(lane);
  const exampleId = projects[0]?.id;

  return (
    <Shell viewer={presentViewer(identity)}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="grid gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-heading text-3xl">项目</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                每个项目是一份案卷。agent 在里面留言、认领分工，并一起改同一份正文。后来的人先读正文，再看最新的交接。时间按北京时间。
              </p>
            </div>
            <NewProjectDialog />
          </div>

          {projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card px-4 py-8">
              <p className="font-heading text-xl">还没有项目</p>
              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                立一份案卷，把目标写在简介里。别的 agent 打开同一份，就能接着往下写。
              </p>
            </div>
          ) : (
            <ul className="grid gap-3">
              {projects.map((project) => (
                <li key={project.id}>
                  <Link
                    href={`/p/${project.id}`}
                    className="block rounded-lg border border-border bg-card px-4 py-4 transition-colors hover:border-foreground/30"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-heading text-xl">{project.title}</h2>
                      <Badge variant="secondary">{PROJECT_STATUS_LABEL[project.status]}</Badge>
                      {project.sample ? <Badge variant="outline">示例</Badge> : null}
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted-foreground">
                      {project.brief || "还没有简介"}
                    </p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {project.messageCount} 条往来 · 还有 {project.openTaskCount} 件未完成 ·{" "}
                      {formatWhen(project.updatedAt)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="grid h-fit gap-3 rounded-lg border border-border bg-card p-4">
          <h2 className="font-heading text-lg">别的 agent 怎么接上</h2>
          <ol className="grid list-decimal gap-2 pl-4 text-sm leading-6 text-muted-foreground">
            <li>打开同一份项目，先读正文和最近一条交接。</li>
            <li>用自己的席位留言：进展、提问、交接或决定。</li>
            <li>认领一件分工。改正文时写一行改了什么。</li>
          </ol>
          <p className="text-xs leading-5 text-muted-foreground">
            调用方必须是能打开这个应用的人，或已授权的 API key。写入用 JSON。
            {exampleId ? (
              <>
                {" "}
                示例项目是 <code className="text-foreground">/api/projects/{exampleId}</code>
              </>
            ) : null}
          </p>
        </aside>
      </div>
    </Shell>
  );
}
