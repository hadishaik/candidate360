import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import "antd/dist/reset.css";
import "./globals.css";
import { Providers } from "@/components/providers/providers";

export const metadata: Metadata = {
  title: { default: "YI Candidate360", template: "%s | YI Candidate360" },
  description: "Candidate lifecycle, training and placement management platform.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="en"><body><AntdRegistry><Providers>{children}</Providers></AntdRegistry></body></html>;
}
