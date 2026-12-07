import { afterEach, describe, expect, it, vi } from "vitest";
import { getAdminEmail, isAdminEmail } from "@/lib/admin";
import {
  getTopDigitransitUsers,
  incrementDigitransitCallCount,
  recordUserLogin,
  trackDigitransitCalls,
  type UsageQueryClient,
} from "@/lib/usage";

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    digitransitApiCall: {
      create: vi.fn(),
    },
    user: {
      updateMany: vi.fn(),
    },
  }),
}));

describe("Admin email check", () => {
  const originalAdmin = process.env.ADMIN;

  afterEach(() => {
    if (originalAdmin === undefined) delete process.env.ADMIN;
    else process.env.ADMIN = originalAdmin;
  });

  it("matches ADMIN case-insensitively with whitespace trimming", () => {
    process.env.ADMIN = "  Kalle.Keskinen@gmail.com ";
    expect(getAdminEmail()).toBe("kalle.keskinen@gmail.com");
    expect(isAdminEmail("kalle.keskinen@gmail.com")).toBe(true);
    expect(isAdminEmail("KALLE.KESKINEN@GMAIL.COM")).toBe(true);
    expect(isAdminEmail("muu@gmail.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
  });

  it("returns false when ADMIN is unset or empty", () => {
    delete process.env.ADMIN;
    expect(isAdminEmail("kalle.keskinen@gmail.com")).toBe(false);
    process.env.ADMIN = "   ";
    expect(isAdminEmail("kalle.keskinen@gmail.com")).toBe(false);
  });
});

describe("Digitransit usage tracking and top-5 aggregation", () => {
  it("counts every incrementDigitransitCallCount within trackDigitransitCalls", async () => {
    const prismaModule = await import("@/lib/prisma");
    const createSpy = vi.fn().mockResolvedValue({});
    vi.spyOn(prismaModule, "getPrisma").mockReturnValue({
      digitransitApiCall: { create: createSpy },
    } as never);

    const result = await trackDigitransitCalls("user-1", async () => {
      incrementDigitransitCallCount();
      incrementDigitransitCallCount();
      incrementDigitransitCallCount();
      return "ok";
    });

    expect(result).toBe("ok");
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledWith({
      data: { userId: "user-1", count: 3 },
    });
  });

  it("queries top 5 users separately for 24h and 30d windows", async () => {
    const now = new Date("2026-12-05T12:00:00Z");
    const groupByMock = vi
      .fn()
      .mockResolvedValueOnce([
        { userId: "u2", _sum: { count: 14 } },
        { userId: "u1", _sum: { count: 5 } },
      ])
      .mockResolvedValueOnce([
        { userId: "u1", _sum: { count: 120 } },
        { userId: "u2", _sum: { count: 40 } },
      ]);
    const findManyMock = vi.fn().mockResolvedValue([
      { id: "u1", email: "eka@example.com", name: "Eka" },
      { id: "u2", email: "toka@example.com", name: "Toka" },
    ]);

    const fakeClient: UsageQueryClient = {
      digitransitApiCall: { groupBy: groupByMock },
      user: { findMany: findManyMock },
    };

    const leaderboard = await getTopDigitransitUsers(now, fakeClient);

    expect(groupByMock).toHaveBeenCalledTimes(2);
    expect(groupByMock.mock.calls[0][0].where.createdAt.gte.toISOString()).toBe(
      "2026-12-04T12:00:00.000Z"
    );
    expect(groupByMock.mock.calls[1][0].where.createdAt.gte.toISOString()).toBe(
      "2026-11-05T12:00:00.000Z"
    );
    expect(groupByMock.mock.calls[0][0].take).toBe(5);
    expect(leaderboard.last24h).toEqual([
      { userId: "u2", email: "toka@example.com", name: "Toka", calls: 14 },
      { userId: "u1", email: "eka@example.com", name: "Eka", calls: 5 },
    ]);
    expect(leaderboard.last30d).toEqual([
      { userId: "u1", email: "eka@example.com", name: "Eka", calls: 120 },
      { userId: "u2", email: "toka@example.com", name: "Toka", calls: 40 },
    ]);
  });

  it("updates User.lastLoginAt via recordUserLogin and ignores empty userId", async () => {
    const prismaModule = await import("@/lib/prisma");
    const updateManySpy = vi.fn().mockResolvedValue({ count: 1 });
    vi.spyOn(prismaModule, "getPrisma").mockReturnValue({
      user: { updateMany: updateManySpy },
    } as never);

    const loginTime = new Date("2026-12-07T14:35:00.000Z");
    await recordUserLogin("", loginTime);
    expect(updateManySpy).not.toHaveBeenCalled();

    await recordUserLogin("user-1", loginTime);
    expect(updateManySpy).toHaveBeenCalledTimes(1);
    expect(updateManySpy).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { lastLoginAt: loginTime },
    });
  });
});
