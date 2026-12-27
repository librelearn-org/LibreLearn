import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import { TRPCError } from "@trpc/server";
import type { AppRouter } from "~/server/main";
import { prisma } from "~/utils/prisma";
import { TaalSlugEnum } from "~/components/Icons";

type CallerContext = Parameters<AppRouter["createCaller"]>[0];

let appRouter: AppRouter;
const TEST_AUTH_SECRET = "12345678901234567890123456789012_test_secret_value";

const createdUserIds = new Set<string>();
const createdPostIds = new Set<string>();
const createdListIds = new Set<string>();

beforeAll(async () => {
  if (!process.env.AUTH_SECRET) {
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;
  }

  ({ appRouter } = await import("~/server/main"));
});

beforeEach(async () => {
  const { setArtificialEndpointLag } = await import("~/server/trpc");
  setArtificialEndpointLag(false);
  // Ensure every test starts from a clean DB and deterministic auth config.
  await cleanupArtifacts();
  process.env.AUTH_SECRET = TEST_AUTH_SECRET;
  await prisma.config.upsert({
    where: { key: "safeMode" },
    update: { value: false },
    create: { key: "safeMode", value: false },
  });
});

afterEach(async () => {
  await cleanupArtifacts();
});

afterAll(async () => {
  await cleanupArtifacts();
  await prisma.$disconnect();
});

function makeCaller(user?: {
  id: string;
  email?: string;
  name?: string;
  role?: string;
}) {
  const ctx = { prisma, user } as unknown as CallerContext;
  const caller = appRouter.createCaller(ctx);
  return { caller };
}

async function createTestUser(admin?: boolean) {
  const userId = crypto.randomUUID();
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const user = await prisma.user.create({
    data: {
      id: userId,
      name: `Test User ${unique}`,
      email: `test-${unique}@example.com`,
      emailVerified: true,
      role: admin ? "admin" : "user",
    },
  });
  createdUserIds.add(user.id);
  return user;
}

async function cleanupArtifacts() {
  const listIds = [...createdListIds];
  const userIds = [...createdUserIds];

  await prisma.config.deleteMany({
    where: {
      isConfig: true,
    },
  });
  await prisma.listItemSaved.deleteMany({ where: { listId: { in: listIds } } });
  await prisma.list.deleteMany({ where: { id: { in: listIds } } });
  if (userIds.length > 0) {
    await prisma.list.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  createdPostIds.clear();
  createdListIds.clear();
  createdUserIds.clear();
}

describe("tRPC endpoints (integration)", () => {
  describe("user", () => {
    it("nothing works if we are banned", async () => {
      const user = await createTestUser();
      await prisma.user.update({
        where: {
          id: user.id,
        },
        data: {
          banned: true,
        },
      });
      const { caller } = makeCaller({
        id: user.id,
        email: user.email,
        name: user.name,
      });

      expect(caller.user.hello()).rejects.toThrow();
    });

    it("works if we are not banned", async () => {
      const user = await createTestUser();
      const { caller } = makeCaller({
        id: user.id,
        email: user.email,
        name: user.name,
      });

      expect(await caller.user.hello()).toBe("hello world");
    });
  });

  describe("learn", () => {
    describe("Getting lists with getList", () => {
      it("creates a list and fetches it by ID via getList", async () => {
        const user = await createTestUser();
        const { caller } = makeCaller({
          id: user.id,
          email: user.email,
          name: user.name,
        });

        const createdList = await prisma.list.create({
          data: {
            name: `Topwoorden-${Date.now()}`,
            ownerId: user.id,
            listItems: {
              create: [
                { vraag: "cat", antwoord: "kat" },
                { vraag: "dog", antwoord: "hond" },
              ],
            },
            fromLanguage: TaalSlugEnum.EN,
            toLanguage: TaalSlugEnum.NL,
          },
          include: { listItems: true },
        });
        createdListIds.add(createdList.id);

        const fetched = await caller.learn.getList({ id: createdList.id });

        expect(fetched).not.toBeNull();
        expect(fetched?.id).toBe(createdList.id);
        expect(fetched?.name).toBe(createdList.name);
        expect(fetched?.owner?.name).toBe(user.name);
        expect(fetched?.listItems.length).toBe(2);
        expect(
          fetched?.listItems.some(
            (item) => item.vraag === "cat" && item.antwoord === "kat",
          ),
        ).toBe(true);
        expect(
          fetched?.listItems.some(
            (item) => item.vraag === "dog" && item.antwoord === "hond",
          ),
        ).toBe(true);
      });

      it("returns null when getList is called with an ID that does not exist", async () => {
        const user = await createTestUser();

        const { caller } = makeCaller({
          id: user.id,
          email: user.email,
          name: user.name,
        });
        const result = await caller.learn.getList({
          id: "non-existent-list-id",
        });

        expect(result).toBeNull();
      });
    });

    describe("Creating and updating lists", () => {
      it("creates a list", async () => {
        const user = await createTestUser();

        const { caller } = makeCaller({
          id: user.id,
          email: user.email,
          name: user.name,
        });
        const created = await caller.learn.upsertList({
          name: `Topwoorden-${Date.now()}`,
          list: [{ vraag: "vraag", antwoord: "antwoord" }],
          language: TaalSlugEnum.NL,
          fromLanguage: TaalSlugEnum.EN,
          toLanguage: TaalSlugEnum.NL,
        });
        createdListIds.add(created.id);

        expect(created.ownerId).toBe(user.id);
        expect(created.listItems.length).toBe(1);
        expect(created.listItems[0].vraag).toBe("vraag");
        expect(created.listItems[0].antwoord).toBe("antwoord");
      });

      it("updates a list", async () => {
        const user = await createTestUser();
        const updatedName = `Updated Topwoorden-${Date.now()}`;

        const createdList = await prisma.list.create({
          data: {
            name: `Topwoorden-${Date.now()}`,
            ownerId: user.id,
            listItems: {
              create: [{ vraag: "vraag", antwoord: "antwoord" }],
            },
            fromLanguage: TaalSlugEnum.EN,
            toLanguage: TaalSlugEnum.NL,
          },
          include: { listItems: true },
        });
        createdListIds.add(createdList.id);

        const { caller } = makeCaller({
          id: user.id,
          email: user.email,
          name: user.name,
        });
        const updated = await caller.learn.upsertList({
          id: createdList.id,
          name: updatedName,
          list: [{ vraag: "vraag2", antwoord: "antwoord2" }],
          language: TaalSlugEnum.NL,
          fromLanguage: TaalSlugEnum.FR,
          toLanguage: TaalSlugEnum.EN,
        });
        expect(updated.id).toBe(createdList.id);
        expect(updated.name).toBe(updatedName);
        expect(updated.fromLanguage).toBe(TaalSlugEnum.FR);
        expect(updated.toLanguage).toBe(TaalSlugEnum.EN);
        expect(updated.listItems.length).toBe(1);
        expect(updated.listItems[0].vraag).toBe("vraag2");
        expect(updated.listItems[0].antwoord).toBe("antwoord2");
      });

      describe("item cap", () => {
        const items = (n: number) =>
          Array.from({ length: n }, (_, i) => ({
            vraag: `v${i}`,
            antwoord: `a${i}`,
          }));
        const save = (
          caller: ReturnType<typeof makeCaller>["caller"],
          n: number,
        ) =>
          caller.learn.upsertList({
            name: `cap-${Date.now()}`,
            list: items(n),
            language: TaalSlugEnum.NL,
            fromLanguage: TaalSlugEnum.EN,
            toLanguage: TaalSlugEnum.NL,
          });

        it("new accounts 750 words max", async () => {
          const user = await createTestUser();
          const { caller } = makeCaller({ id: user.id });

          const created = await save(caller, 750);
          createdListIds.add(created.id);
          expect(created.listItems.length).toBe(750);

          await expect(save(caller, 751)).rejects.toThrow("maximaal 750");
        });

        it("old accounts 1.5K words max", async () => {
          const user = await createTestUser();
          await prisma.user.update({
            where: { id: user.id },
            data: {
              createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
            },
          });
          const { caller } = makeCaller({ id: user.id });

          const created = await save(caller, 1500);
          createdListIds.add(created.id);
          expect(created.listItems.length).toBe(1500);

          expect(save(caller, 1501)).rejects.toThrow("maximaal 1500");
        });
      });
    });

    it("get the users lists", async () => {
      const user = await createTestUser();

      const createdList1 = await prisma.list.create({
        data: {
          name: `Topwoorden1-${Date.now()}`,
          ownerId: user.id,
          listItems: {
            create: [{ vraag: "vraag1", antwoord: "antwoord1" }],
          },
          fromLanguage: TaalSlugEnum.EN,
          toLanguage: TaalSlugEnum.NL,
        },
        include: { listItems: true },
      });
      createdListIds.add(createdList1.id);

      const createdList2 = await prisma.list.create({
        data: {
          name: `Topwoorden2-${Date.now()}`,
          ownerId: user.id,
          listItems: {
            create: [{ vraag: "vraag2", antwoord: "antwoord2" }],
          },
          fromLanguage: TaalSlugEnum.EN,
          toLanguage: TaalSlugEnum.NL,
        },
        include: { listItems: true },
      });
      createdListIds.add(createdList2.id);

      const { caller } = makeCaller({
        id: user.id,
        email: user.email,
        name: user.name,
      });
      const lists = await caller.learn.getUserLists();

      expect(lists.some((list) => list.id === createdList1.id)).toBe(true);
      expect(lists.some((list) => list.id === createdList2.id)).toBe(true);
    });
  });

  describe("admin", () => {
    it("allows admins to get user profile with admin.getUserProfile", async () => {
      const admin = await createTestUser(true);
      const user = await createTestUser();
      const { caller } = makeCaller({
        id: admin.id,
        email: admin.email,
        name: admin.name,
      });

      const profile = await caller.admin.getUserProfile(user.id);
      expect(profile?.id).toBe(user.id);
      expect(profile?.email).toBe(user.email);
    });
  });

  describe("banning", () => {
    it("Ban a user from using the platform", async () => {
      const admin = await createTestUser(true);
      const user = await createTestUser(false);
      const { caller: adminCaller } = makeCaller({
        id: admin.id,
        email: admin.email,
        name: admin.name,
      });
      const { caller: userCaller } = makeCaller({
        id: user.id,
        email: user.id,
        name: user.name,
      });
      await adminCaller.admin.toggleBanUser({
        userId: user.id,
        banned: true,
      });

      expect(userCaller.user.hello()).rejects.toThrow();
    });
    it("Unban a user from using the platform", async () => {
      const admin = await createTestUser(true);
      const user = await createTestUser(false);
      await prisma.user.update({
        where: {
          id: user.id,
        },
        data: {
          banned: true,
        },
      });
      const { caller: adminCaller } = makeCaller({
        id: admin.id,
        email: admin.email,
        name: admin.name,
      });
      const { caller: userCaller } = makeCaller({
        id: user.id,
        email: user.id,
        name: user.name,
      });

      expect(userCaller.user.hello()).rejects.toThrow();
      await adminCaller.admin.toggleBanUser({
        userId: user.id,
        banned: false,
      });

      expect(await userCaller.user.hello()).toBe("hello world");
    });
    it("Prevent a non admin user from banning", async () => {
      const notadmin = await createTestUser(false);
      const user = await createTestUser(false);
      const { caller: notadminCaller } = makeCaller({
        id: notadmin.id,
        email: notadmin.email,
        name: notadmin.name,
      });
      const { caller: userCaller } = makeCaller({
        id: user.id,
        email: user.id,
        name: user.name,
      });
      await expect(
        notadminCaller.admin.toggleBanUser({
          userId: user.id,
          banned: true,
        }),
      ).rejects.toThrow();

      expect(await userCaller.user.hello()).toBe("hello world");
    });
    it("Prevent banning the user that is banning", async () => {
      const admin = await createTestUser(true);
      const { caller: adminCaller } = makeCaller({
        id: admin.id,
        email: admin.email,
        name: admin.name,
      });
      await expect(
        adminCaller.admin.toggleBanUser({
          userId: admin.id,
          banned: true,
        }),
      ).rejects.toThrow();

      expect(await adminCaller.user.hello()).toBe("hello world");
    });
  });

  describe("study (FSRS)", () => {
    it("returns only current user's pending FSRS SPACED sessions with accurate remainingCount", async () => {
      const user = await createTestUser();
      const other = await createTestUser();
      const list = await prisma.list.create({
        data: {
          name: "FSRS Lijst",
          ownerId: user.id,
          fromLanguage: TaalSlugEnum.EN,
          toLanguage: TaalSlugEnum.NL,
        },
      });
      createdListIds.add(list.id);

      const endOfToday = new Date("2026-12-21T22:59:59.999Z");
      const dueDate = new Date("2026-12-20T12:00:00.000Z");
      const futureDate = new Date("2099-01-01T12:00:00.000Z");

      const makeSession = (
        userId: string,
        type: "SPACED" | "SESSION",
        methodId: string,
        cards: Array<{ queueIndex: number | null; nextReview: Date }>,
      ) =>
        prisma.learnSession.create({
          data: {
            userId,
            listId: list.id,
            type,
            learnFormat: "gedachten",
            methodId,
            cards: {
              create: cards.map((c, i) => ({
                question: `q${i}`,
                answer: `a${i}`,
                methodId,
                queueIndex: c.queueIndex,
                nextReview: c.nextReview,
              })),
            },
          },
        });

      const queuedSession = await makeSession(user.id, "SPACED", "fsrs", [
        { queueIndex: 0, nextReview: futureDate },
        { queueIndex: null, nextReview: futureDate },
      ]);
      const dueAgainSession = await makeSession(user.id, "SPACED", "fsrs", [
        { queueIndex: null, nextReview: dueDate },
        { queueIndex: null, nextReview: futureDate },
      ]);
      await makeSession(user.id, "SESSION", "fsrs", [
        { queueIndex: 0, nextReview: dueDate },
      ]);
      await makeSession(user.id, "SPACED", "simple", [
        { queueIndex: 0, nextReview: dueDate },
      ]);
      await makeSession(user.id, "SPACED", "fsrs", [
        { queueIndex: null, nextReview: futureDate },
      ]);
      await makeSession(other.id, "SPACED", "fsrs", [
        { queueIndex: 0, nextReview: dueDate },
      ]);

      const { caller } = makeCaller({
        id: user.id,
        email: user.email,
        name: user.name,
      });
      const result = await caller.study.getPendingFsrsSessions({ endOfToday });

      expect(result.map((s) => s.id).sort()).toEqual(
        [queuedSession.id, dueAgainSession.id].sort(),
      );
      expect(result.every((s) => s.remainingCount === 1)).toBe(true);
      expect(result[0]?.list?.name).toBe("FSRS Lijst");
    });

    it("deletes own session, rejects other users, and preserves permanent FSRS data", async () => {
      const user = await createTestUser();
      const other = await createTestUser();
      const session = await prisma.learnSession.create({
        data: {
          userId: user.id,
          type: "SPACED",
          learnFormat: "gedachten",
          methodId: "fsrs",
          cards: {
            create: [
              {
                question: "cat",
                answer: "kat",
                methodId: "fsrs",
                queueIndex: 0,
              },
            ],
          },
        },
      });
      const perm = await prisma.userPermanentCardData.create({
        data: {
          userId: user.id,
          question: "cat",
          answer: "kat",
          metaData: {
            create: {
              method: "fsrs",
              phase: 2,
              nextReview: new Date("2026-12-22T12:00:00.000Z"),
              data: { stability: 3 },
            },
          },
        },
      });

      const otherCaller = makeCaller({
        id: other.id,
        email: other.email,
        name: other.name,
      }).caller;
      await expect(
        otherCaller.study.deleteSession({ sessionId: session.id }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });

      const userCaller = makeCaller({
        id: user.id,
        email: user.email,
        name: user.name,
      }).caller;
      expect(
        await userCaller.study.deleteSession({ sessionId: session.id }),
      ).toEqual({ ok: true });

      expect(
        await prisma.learnSession.findUnique({ where: { id: session.id } }),
      ).toBeNull();
      expect(
        await prisma.linkedMetaData.findUnique({
          where: {
            userPermanentCardDataId_method: {
              userPermanentCardDataId: perm.id,
              method: "fsrs",
            },
          },
        }),
      ).not.toBeNull();
    });
  });

  describe("artificial lag", () => {
    it.skip("delays endpoint response by 10 seconds when flag is enabled", async () => {
      const { setArtificialEndpointLag } = await import("~/server/trpc");
      const { caller } = makeCaller();
      setArtificialEndpointLag(true);
      const start = Date.now();
      try {
        const res = await caller.user.hello();
        const duration = Date.now() - start;
        expect(res).toBe("hello world");
        expect(duration).toBeGreaterThanOrEqual(9900);
      } finally {
        setArtificialEndpointLag(false);
      }
    }, 15000);
  });
});
