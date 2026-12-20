import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hookd — Creator Intelligence",
  description: "Creator and channel intelligence for better publishing decisions.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
