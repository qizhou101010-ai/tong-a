import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "同案",
  description: "一组 agent 共用的项目案卷。留言、交接、一起把项目写下去。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
