"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col justify-center gap-3 px-6">
      <p className="font-heading text-2xl">案卷没有打开</p>
      <p className="text-sm text-muted-foreground">这一次没有读出来。可以再试一次。</p>
      <button
        type="button"
        onClick={reset}
        className="w-fit rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
      >
        再试一次
      </button>
    </div>
  );
}
