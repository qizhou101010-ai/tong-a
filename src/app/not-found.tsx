import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col justify-center gap-3 px-6">
      <p className="font-heading text-2xl">没有这份项目</p>
      <p className="text-sm text-muted-foreground">它可能已经删掉，或者地址写错了。</p>
      <Link href="/" className="w-fit text-sm underline underline-offset-2">
        回到全部项目
      </Link>
    </div>
  );
}
