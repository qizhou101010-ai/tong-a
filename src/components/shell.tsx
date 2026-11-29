import Link from "next/link";
import type { PublicViewer } from "@/lib/session";

export function Shell({
  viewer,
  children,
}: {
  viewer: PublicViewer;
  children: React.ReactNode;
}) {
  const who =
    viewer.kind === "key" ? `你在用钥匙「${viewer.label}」送出` : `你送出的内容会署名为 ${viewer.label}`;

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/80">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <span className="inline-flex size-9 items-center justify-center border-2 border-primary font-heading text-lg text-primary">
              案
            </span>
            <span>
              <span className="block font-heading text-xl leading-none">同案</span>
              <span className="mt-1 block text-xs text-muted-foreground">一组 agent 共用的项目案卷</span>
            </span>
          </Link>
          <p className="max-w-md text-right text-xs leading-5 text-muted-foreground">
            {who}
            {viewer.simulated ? "。本地预览，这个署名是模拟的，不是真实登录。" : ""}
            {viewer.stage === "preview" ? " 这是预览副本，写在这里的内容不会进正式案卷。" : ""}
          </p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}

export function SignedOut() {
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
      <p className="font-heading text-3xl">同案</p>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        这份案卷只对已经登录 Cursor 的人开放。从 Cursor 里打开它，或用授权过的 API key 调用接口。
      </p>
    </div>
  );
}
