import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lacquer Library | Your polish collection",
  description: "Find your shades, track your collection, and choose your next manicure.",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}

