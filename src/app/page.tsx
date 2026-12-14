"use client";

import { useSession } from "next-auth/react";
import { TripsProvider, useTrips } from "@/components/providers/trips-provider";
import { LoginScreen } from "@/components/auth/login-screen";
import { UserMenu } from "@/components/auth/user-menu";
import { TripWizard } from "@/components/trip-wizard/trip-wizard";
import { LiveDashboard } from "@/components/live-view/live-dashboard";
import { AdminUsageFooter } from "@/components/admin/admin-usage-footer";
import packageJson from "../../package.json";

function AppContent({ isAdmin }: { isAdmin: boolean }) {
  const { isSetupDone, loading } = useTrips();

  return (
    <main className="min-h-screen w-full max-w-lg mx-auto px-4 py-6">
      <div className="flex items-center justify-between gap-2 mb-6">
        <h1 className="text-2xl font-bold text-primary">Tehoreitit</h1>
        <UserMenu />
      </div>
      {loading ? (
        <p className="text-sm text-muted-foreground">Ladataan...</p>
      ) : isSetupDone ? (
        <LiveDashboard />
      ) : (
        <TripWizard />
      )}
      <footer className="mt-10 border-t pt-4 text-center text-xs text-muted-foreground">
        Versio {packageJson.version}, 14.12.2026 20:41
      </footer>
      {isAdmin && <AdminUsageFooter />}
    </main>
  );
}

export default function Home() {
  const { data: session, status } = useSession();

  if (status === "loading") {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <p className="text-sm text-muted-foreground">Ladataan...</p>
      </main>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  return (
    <TripsProvider>
      <AppContent isAdmin={Boolean(session.user?.isAdmin)} />
    </TripsProvider>
  );
}
