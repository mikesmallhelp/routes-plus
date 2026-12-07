import { AsyncLocalStorage } from "node:async_hooks";
import { getPrisma } from "./prisma";

interface CallCounterContext {
  count: number;
}

const callCounterStorage = new AsyncLocalStorage<CallCounterContext>();

export function incrementDigitransitCallCount(): void {
  const store = callCounterStorage.getStore();
  if (store) {
    store.count += 1;
  }
}

export async function recordUserLogin(
  userId: string,
  now: Date = new Date()
): Promise<void> {
  if (!userId) return;
  try {
    await getPrisma().user.updateMany({
      where: { id: userId },
      data: { lastLoginAt: now },
    });
  } catch (error) {
    console.error("[Usage] Failed to record user lastLoginAt:", error);
  }
}

export async function recordDigitransitCalls(
  userId: string,
  count: number
): Promise<void> {
  if (!userId || count <= 0) return;
  try {
    await getPrisma().digitransitApiCall.create({
      data: { userId, count },
    });
  } catch (error) {
    console.error("[Usage] Failed to record Digitransit API calls:", error);
  }
}

/**
 * Run a handler while counting every HTTP request sent to api.digitransit.fi,
 * then persist the total count for `userId` in one DB write.
 */
export async function trackDigitransitCalls<T>(
  userId: string,
  fn: () => Promise<T>
): Promise<T> {
  const ctx: CallCounterContext = { count: 0 };
  try {
    return await callCounterStorage.run(ctx, fn);
  } finally {
    if (ctx.count > 0) {
      await recordDigitransitCalls(userId, ctx.count);
    }
  }
}

export interface TopUsageUser {
  userId: string;
  email: string | null;
  name: string | null;
  calls: number;
}

export interface UsageLeaderboard {
  last24h: TopUsageUser[];
  last30d: TopUsageUser[];
}

export interface UsageQueryClient {
  digitransitApiCall: {
    groupBy: (args: {
      by: ["userId"];
      where: { createdAt: { gte: Date } };
      _sum: { count: true };
      orderBy: { _sum: { count: "desc" } };
      take: number;
    }) => Promise<Array<{ userId: string; _sum: { count: number | null } }>>;
  };
  user: {
    findMany: (args: {
      where: { id: { in: string[] } };
      select: { id: true; email: true; name: true };
    }) => Promise<Array<{ id: string; email: string | null; name: string | null }>>;
  };
}

async function queryTopUsersSince(
  client: UsageQueryClient,
  since: Date,
  limit: number = 5
): Promise<TopUsageUser[]> {
  const grouped = await client.digitransitApiCall.groupBy({
    by: ["userId"],
    where: { createdAt: { gte: since } },
    _sum: { count: true },
    orderBy: { _sum: { count: "desc" } },
    take: limit,
  });

  if (grouped.length === 0) return [];

  const users = await client.user.findMany({
    where: { id: { in: grouped.map((g) => g.userId) } },
    select: { id: true, email: true, name: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));

  return grouped.map((g) => {
    const user = byId.get(g.userId);
    return {
      userId: g.userId,
      email: user?.email ?? null,
      name: user?.name ?? null,
      calls: g._sum.count ?? 0,
    };
  });
}

export async function getTopDigitransitUsers(
  now: Date = new Date(),
  client: UsageQueryClient = getPrisma() as unknown as UsageQueryClient
): Promise<UsageLeaderboard> {
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [last24h, last30d] = await Promise.all([
    queryTopUsersSince(client, since24h, 5),
    queryTopUsersSince(client, since30d, 5),
  ]);

  return { last24h, last30d };
}
