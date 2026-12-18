import { beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import type { TrpcContext } from "./_core/context";
import { canManageKnowledgeBase, isBigBBMerchantApplication } from "../shared/knowledgeBaseAccess";

vi.mock("./db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./db")>();
  return {
    ...actual,
    getMerchantApplicationByUser: vi.fn(),
    getAllArticles: vi.fn(),
    createArticle: vi.fn(),
  };
});

import * as db from "./db";
import { appRouter } from "./routers";

function context(user: TrpcContext["user"]): TrpcContext {
  return {
    user,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

function user(id: number, role = "user") {
  return {
    id,
    openId: `test-user-${id}`,
    email: null,
    name: "Access test",
    loginMethod: "test",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  } as NonNullable<TrpcContext["user"]>;
}

describe("knowledge base access", () => {
  beforeEach(() => vi.clearAllMocks());

  it("allows the approved 大BB錢幣店 owner and admins", () => {
    const ownerApp = { merchantName: "大BB錢幣店®", status: "approved" };
    expect(canManageKnowledgeBase(user(10), ownerApp)).toBe(true);
    expect(canManageKnowledgeBase(user(1, "admin"), null)).toBe(true);
    expect(isBigBBMerchantApplication(ownerApp)).toBe(true);
  });

  it("does not expose the dashboard link to ordinary, other, or pending merchants", () => {
    expect(isBigBBMerchantApplication({ merchantName: "一般商戶", status: "approved" })).toBe(false);
    expect(isBigBBMerchantApplication({ merchantName: "大BB錢幣店", status: "pending" })).toBe(false);
    expect(canManageKnowledgeBase(user(11), null)).toBe(false);
    expect(canManageKnowledgeBase(user(12), { merchantName: "另一商戶", status: "approved" })).toBe(false);
  });

  it("returns 401 for unauthenticated article administration", async () => {
    const caller = appRouter.createCaller(context(null));
    await expect(caller.articles.adminList()).rejects.toMatchObject<Partial<TRPCError>>({
      code: "UNAUTHORIZED",
    });
  });

  it("allows the approved shop owner to use the management API without admin role", async () => {
    vi.mocked(db.getMerchantApplicationByUser).mockResolvedValue({
      merchantName: "大BB錢幣店",
      status: "approved",
    } as never);
    vi.mocked(db.getAllArticles).mockResolvedValue([]);
    vi.mocked(db.createArticle).mockResolvedValue(702);

    const caller = appRouter.createCaller(context(user(10)));
    await expect(caller.articles.canManage()).resolves.toBe(true);
    await expect(caller.articles.adminList()).resolves.toEqual([]);
    await expect(caller.articles.create({
      slug: "owner-access-test",
      title: "Owner access test",
      content: "Test",
      isPublished: 0,
    })).resolves.toEqual({ id: 702 });
  });

  it.each([
    ["ordinary member", undefined],
    ["other approved merchant", { merchantName: "另一商戶", status: "approved" }],
  ])("returns 403 for %s", async (_label, application) => {
    vi.mocked(db.getMerchantApplicationByUser).mockResolvedValue(application as never);
    const caller = appRouter.createCaller(context(user(20)));
    await expect(caller.articles.canManage()).rejects.toMatchObject<Partial<TRPCError>>({
      code: "FORBIDDEN",
    });
    await expect(caller.articles.create({
      slug: "forbidden-test",
      title: "Forbidden test",
      content: "Test",
      isPublished: 0,
    })).rejects.toMatchObject<Partial<TRPCError>>({ code: "FORBIDDEN" });
    expect(db.createArticle).not.toHaveBeenCalled();
  });
});
