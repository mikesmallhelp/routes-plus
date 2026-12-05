"use client";

import useSWR from "swr";
import type { TopUsageUser, UsageLeaderboard } from "@/lib/usage";
import { Card, CardContent } from "@/components/ui/card";

async function fetchAdminUsage(): Promise<UsageLeaderboard> {
  const res = await fetch("/api/admin/usage");
  if (!res.ok) throw new Error("Failed to fetch admin usage");
  return (await res.json()) as UsageLeaderboard;
}

function UsageList({ title, rows }: { title: string; rows: TopUsageUser[] }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-foreground">{title}</div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">Ei kutsuja.</p>
      ) : (
        <ol className="space-y-1 text-xs">
          {rows.map((row, idx) => (
            <li
              key={row.userId}
              className="flex items-center justify-between gap-2 text-muted-foreground"
            >
              <span className="truncate">
                {idx + 1}. {row.email ?? row.name ?? row.userId}
              </span>
              <span className="tabular-nums font-medium text-foreground shrink-0">
                {row.calls}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function AdminUsageFooter() {
  const { data, error } = useSWR("admin-usage", fetchAdminUsage, {
    refreshInterval: 60_000,
    revalidateOnFocus: false,
  });

  return (
    <section aria-label="Ylläpitäjän käyttötilastot" className="mt-4">
      <Card className="border bg-muted/30">
        <CardContent className="p-3 space-y-3">
          <div className="text-xs font-semibold text-primary">
            Digitransit-kutsut (Top 5)
          </div>
          {error ? (
            <p className="text-xs text-destructive">
              Tilastojen haku epäonnistui.
            </p>
          ) : !data ? (
            <p className="text-xs text-muted-foreground">Ladataan tilastoja...</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <UsageList title="Viimeiset 24 h" rows={data.last24h} />
              <UsageList title="Viimeiset 30 vrk" rows={data.last30d} />
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
