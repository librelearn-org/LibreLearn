import { describe, expect, it } from "bun:test";
import { Grade, Phase } from "@siemsiem/learnlib";
import type { inferProcedureOutput } from "@trpc/server";
import { toLearnLib } from "~/components/learn/learnSyncHelper";
import type { AppRouter } from "~/server/main";
import {
  buildOpenSessionsWhere,
  NON_SPACED_OPEN_SESSION_WINDOW_MS,
  resolveSpacedQueueIndex,
} from "~/server/routers/study";

type SessionData = inferProcedureOutput<AppRouter["study"]["getLearnSession"]>;

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    id: "session-1",
    type: "SESSION",
    learnFormat: "toets",
    userId: "user-1",
    listId: "list-1",
    config: { fsrs: { enableFuzz: false } },
    createdAt: now,
    updatedAt: now,
    methodId: "fsrs",
    graderId: "basic",
    queueUpdaterId: "simple",
    list: { id: "list-1", name: "Test" },
    cards: [
      {
        id: "c-done",
        question: "done",
        answer: "klaar",
        phase: Phase.Review,
        queueIndex: null,
        lastReviewed: now,
        nextReview: now,
        metaData: { reps: 2 },
        learnSessionId: "session-1",
        methodId: "fsrs",
        history: [
          {
            id: "h-1",
            cardId: null,
            date: now,
            answer: "klaar",
            grade: Grade.Good,
            userPermanentCardDataId: null,
            learnSessionCardId: "c-done",
          },
        ],
      },
      {
        id: "c-second",
        question: "dog",
        answer: "hond",
        phase: Phase.Learning,
        queueIndex: 1,
        lastReviewed: null,
        nextReview: now,
        metaData: { stability: 1 },
        learnSessionId: "session-1",
        methodId: "fsrs",
        history: [],
      },
      {
        id: "c-first",
        question: "cat",
        answer: "kat",
        phase: Phase.Learning,
        queueIndex: 0,
        lastReviewed: null,
        nextReview: now,
        metaData: { stability: 2 },
        learnSessionId: "session-1",
        methodId: "fsrs",
        history: [],
      },
    ],
    ...overrides,
  };
}

describe("toLearnLib", () => {
  it("restores modules, config, metadata, and exact queue order without finished cards", () => {
    const lib = toLearnLib(makeSession());
    const snap = lib.getSnapshot();

    expect(lib.method.id).toBe("fsrs");
    expect(lib.grader.id).toBe("basic");
    expect(lib.queueUpdater.id).toBe("simple");
    expect(lib.getConfig("fsrs")?.enableFuzz).toBe(false);
    expect(snap.cards.length).toBe(3);
    expect(snap.queue.map((c) => c.id)).toEqual(["c-first", "c-second"]);
    expect(snap.queueState.current?.id).toBe("c-first");
    expect(snap.queueState.isDone).toBe(false);
    expect(snap.queueState.initialCount).toBe(3);
    expect(snap.queueState.progress).toBeCloseTo(1 / 3);
    expect(snap.cards.find((c) => c.id === "c-done")?.metadata).toEqual({
      reps: 2,
    });
    expect(snap.cards.find((c) => c.id === "c-done")?.history[0]?.cardId).toBe(
      "c-done",
    );
  });

  it("handles completed sessions with an empty queue", () => {
    const session = makeSession();
    session.cards = session.cards.map((c) => ({ ...c, queueIndex: null }));
    const lib = toLearnLib(session);
    const snap = lib.getSnapshot();

    expect(snap.queue).toEqual([]);
    expect(snap.queueState.current).toBeNull();
    expect(snap.queueState.isDone).toBe(true);
    expect(snap.queueState.progress).toBe(1);
  });
});

describe("resolveSpacedQueueIndex", () => {
  it("excludes cards already reviewed today (nextReview after endOfToday) and preserves order for due/new cards", () => {
    const endOfToday = new Date("2026-12-08T22:59:59.999Z");
    const tomorrow = new Date("2026-12-09T12:00:00.000Z");
    const earlierToday = new Date("2026-12-08T10:00:00.000Z");

    const indices = resolveSpacedQueueIndex(
      [
        { id: "already-done", hasLinked: true, linkedNextReview: tomorrow },
        { id: "due-again", hasLinked: true, linkedNextReview: earlierToday },
        { id: "brand-new", hasLinked: false },
        { id: "scheduled-later", hasLinked: false },
      ],
      ["already-done", "brand-new", "due-again"],
      endOfToday,
    );

    expect(indices.get("already-done")).toBeNull();
    expect(indices.get("brand-new")).toBe(0);
    expect(indices.get("due-again")).toBe(1);
    expect(indices.get("scheduled-later")).toBeNull();
  });

  it("includes linked cards due today even if omitted from client snapshot queue", () => {
    const endOfToday = new Date("2026-12-08T22:59:59.999Z");
    const yesterday = new Date("2026-12-07T12:00:00.000Z");

    const indices = resolveSpacedQueueIndex(
      [{ id: "overdue", hasLinked: true, linkedNextReview: yesterday }],
      [],
      endOfToday,
    );

    expect(indices.get("overdue")).toBe(0);
  });
});

describe("buildOpenSessionsWhere", () => {
  it("matches open SPACED sessions of any age and open SESSION sessions started within 24h", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const where = buildOpenSessionsWhere("user-123", now);

    expect(where.userId).toBe("user-123");
    expect(where.cards).toEqual({
      some: {
        queueIndex: { not: null },
      },
    });
    expect(where.OR).toEqual([
      { type: "SPACED" },
      {
        type: "SESSION",
        createdAt: {
          gte: new Date(now.getTime() - NON_SPACED_OPEN_SESSION_WINDOW_MS),
        },
      },
    ]);
  });
});
