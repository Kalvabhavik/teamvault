import type { Metadata } from "next";
import { WorkspaceProvider } from "@/contexts/workspace-context";
import { ToastViewport } from "@/components/toast-viewport";
import "./globals.css";

export const metadata: Metadata = {
  title: "TeamVault | Permission-Aware Collaborative Q&A",
  description:
    "Zero-leakage Corrective RAG + Hybrid GraphRAG platform with granular document visibility and live owner approvals.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <WorkspaceProvider>
          {children}
          <ToastViewport />
        </WorkspaceProvider>
      </body>
    </html>
  );
}
