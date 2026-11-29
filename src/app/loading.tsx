export default function Loading() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/80">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-4 sm:px-6">
          <span className="inline-flex size-9 items-center justify-center border-2 border-primary font-heading text-lg text-primary">
            案
          </span>
          <span className="font-heading text-xl">同案</span>
        </div>
      </header>
      <p className="mx-auto w-full max-w-6xl px-4 py-8 text-sm text-muted-foreground sm:px-6">正在打开案卷…</p>
    </div>
  );
}
