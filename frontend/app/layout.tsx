import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "42stock · 기업의 숫자를 읽다",
  description: "한국 상장기업의 재무제표, 부채와 수주 현황을 공시 출처와 함께 살펴보세요.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ko"><body>{children}</body></html>;
}
