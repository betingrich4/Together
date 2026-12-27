/**
 * Main layout wrapper with top nav and consistent spacing.
 * Provides responsive container, handles nav/tab bar, manages safe areas.
 */
import { ReactNode } from "react";
import { AppNav } from "./app-nav";

export function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppNav />
      <main className="mx-auto max-w-7xl px-4 sm:px-6 py-6">
        {children}
      </main>
    </div>
  );
}
