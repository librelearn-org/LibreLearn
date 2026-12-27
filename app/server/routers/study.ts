import { Grade, Phase } from "@siemsiem/learnlib";
import { TRPCError, type TRPCRouterRecord } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure } from "~/server/trpc";
import type { Prisma, PrismaClient } from "../../../generated/prisma/client";
import {
  learnFormat,
  learnSessionTypes,
} from "../../../generated/prisma/enums";

export const cardHistItemZod = z.object({
  date: z.coerce.date(),
  cardId: z.string().optional(),
  answer: z.string(),
  grade: z.enum(Grade),
});

export const cardZod = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
  methodId: z.string(),
  phase: z.enum(Phase),
  lastReviewed: z.coerce.date().nullish(),
  nextReview: z.coerce.date(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  history: z.array(cardHistItemZod).default([]),
});

export const queueStateZod = z.object({
  current: cardZod.nullable(),
  isDone: z.boolean(),
  initialCount: z.number(),
  progress: z.number(),
});

export const snapshotZod = z.object({
  cards: z.array(cardZod),
  queue: z.array(cardZod),
  queueState: queueStateZod,
});

function getDefaultEndOfToday(): Date {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * Computes per-card queueIndex for spaced sessions so already-scheduled cards
 * whose nextReview is after endOfToday are excluded from today's queue.
 */
export function resolveSpacedQueueIndex(
  cards: Array<{
    id: string;
    hasLinked: boolean;
    linkedNextReview?: Date;
  }>,
  snapshotQueueIds: string[],
  endOfToday: Date,
): Map<string, number | null> {
  const queuePos = new Map(snapshotQueueIds.map((id, idx) => [id, idx]));
  const endMs = endOfToday.getTime();

  const dueCards = cards
    .filter((card) =>
      card.hasLinked
        ? card.linkedNextReview != null &&
          card.linkedNextReview.getTime() <= endMs
        : queuePos.has(card.id),
    )
    .sort(
      (a, b) =>
        (queuePos.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (queuePos.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );

  const result = new Map<string, number | null>();
  for (const card of cards) {
    result.set(card.id, null);
  }
  dueCards.forEach((card, idx) => {
    result.set(card.id, idx);
  });
  return result;
}

type PermanentCardDataWithRelations = Prisma.userPermanentCardDataGetPayload<{
  include: {
    metaData: true;
    history: true;
  };
}>;

async function fetchPermanentCardDataMap(
  prisma: PrismaClient,
  userId: string,
  methodId: string,
  pairs: Array<{ question: string; answer: string }>,
): Promise<Map<string, PermanentCardDataWithRelations>> {
  if (pairs.length === 0) return new Map();

  const savedMetaData = await prisma.userPermanentCardData.findMany({
    where: {
      userId,
      OR: pairs.map((c) => ({
        question: c.question,
        answer: c.answer,
      })),
    },
    include: {
      metaData: { where: { method: methodId } },
      history: { orderBy: { date: "asc" } },
    },
  });

  return new Map(savedMetaData.map((p) => [`${p.question}\0${p.answer}`, p]));
}

// waarom study? omdat learn bezet wat. waarom die andere learn heet? omdat ik eerst naast lijsten ook de leer functie daar wou
export const studyRouting = {
  getPendingFsrsSessions: protectedProcedure
    .input(
      z
        .object({
          endOfToday: z.coerce.date().optional(),
        })
        .optional(),
    )
    .query(async ({ input, ctx }) => {
      const endOfToday = input?.endOfToday ?? getDefaultEndOfToday();
      const dueFilter = {
        OR: [
          { queueIndex: { not: null } },
          { nextReview: { lte: endOfToday } },
        ],
      };

      const sessions = await ctx.prisma.learnSession.findMany({
        where: {
          userId: ctx.user.id,
          type: learnSessionTypes.SPACED,
          methodId: "fsrs",
          cards: { some: dueFilter },
        },
        select: {
          id: true,
          listId: true,
          methodId: true,
          updatedAt: true,
          list: { select: { id: true, name: true, toLanguage: true } },
          _count: {
            select: {
              cards: { where: dueFilter },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      });

      return sessions.map((s) => ({
        id: s.id,
        listId: s.listId,
        methodId: s.methodId,
        updatedAt: s.updatedAt,
        list: s.list,
        remainingCount: s._count.cards,
      }));
    }),
  deleteSession: protectedProcedure
    .input(z.object({ sessionId: z.uuid() }))
    .mutation(async ({ input, ctx }) => {
      const deleted = await ctx.prisma.learnSession.deleteMany({
        where: { id: input.sessionId, userId: ctx.user.id },
      });
      if (deleted.count === 0) {
        throw new TRPCError({
          message: "Session does not exist",
          code: "NOT_FOUND",
        });
      }
      return { ok: true };
    }),
  getSpacedListState: protectedProcedure
    .input(
      z.object({
        listId: z.string().min(1),
        methodId: z.string().min(1),
      }),
    )
    .query(async ({ input, ctx }) => {
      const list = await ctx.prisma.list.findFirst({
        where: { id: input.listId },
        select: {
          listItems: {
            select: { vraag: true, antwoord: true },
          },
        },
      });
      if (!list) {
        throw new TRPCError({
          message: "List does not exist",
          code: "NOT_FOUND",
        });
      }

      const savedByPair = await fetchPermanentCardDataMap(
        ctx.prisma,
        ctx.user.id,
        input.methodId,
        list.listItems.map((i) => ({
          question: i.vraag,
          answer: i.antwoord,
        })),
      );

      const states: Array<{
        question: string;
        answer: string;
        phase: number;
        lastReviewed: Date | null;
        nextReview: Date;
        metaData: unknown;
        history: Array<{
          cardId: string | null;
          date: Date;
          answer: string;
          grade: number;
        }>;
      }> = [];

      for (const perm of savedByPair.values()) {
        const linked = perm.metaData[0];
        if (!linked) continue;
        states.push({
          question: perm.question,
          answer: perm.answer,
          phase: linked.phase,
          lastReviewed: linked.lastReviewed,
          nextReview: linked.nextReview,
          metaData: linked.data,
          history: perm.history.map((h) => ({
            cardId: h.cardId,
            date: h.date,
            answer: h.answer,
            grade: h.grade,
          })),
        });
      }

      return states;
    }),
  startSession: protectedProcedure
    .input(
      z.object({
        snapshot: snapshotZod,
        config: z.record(z.string(), z.unknown()).optional(),
        isSpaced: z.boolean().optional(),
        endOfToday: z.coerce.date().optional(),
        method: z.string().optional(),
        grader: z.string().optional(),
        queueUpdater: z.string().optional(),
        listId: z.string().optional(),
        learnFormat: z.enum(learnFormat),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const methodId = input.method ?? "simple";
      const snapshotQueueIds = input.snapshot.queue.map((c) => c.id);
      const savedByPair = input.isSpaced
        ? await fetchPermanentCardDataMap(
            ctx.prisma,
            ctx.user.id,
            methodId,
            input.snapshot.cards.map((c) => ({
              question: c.question,
              answer: c.answer,
            })),
          )
        : new Map<string, PermanentCardDataWithRelations>();

      const endOfToday = input.endOfToday ?? getDefaultEndOfToday();
      const queueIndexById = input.isSpaced
        ? resolveSpacedQueueIndex(
            input.snapshot.cards.map((card) => {
              const linked = savedByPair.get(`${card.question}\0${card.answer}`)
                ?.metaData[0];
              return {
                id: card.id,
                hasLinked: Boolean(linked),
                linkedNextReview: linked?.nextReview,
              };
            }),
            snapshotQueueIds,
            endOfToday,
          )
        : new Map(snapshotQueueIds.map((id, idx) => [id, idx]));

      const newSession = await ctx.prisma.learnSession.create({
        data: {
          type: input.isSpaced
            ? learnSessionTypes.SPACED
            : learnSessionTypes.SESSION,
          userId: ctx.user.id,
          methodId,
          graderId: input.grader,
          queueUpdaterId: input.queueUpdater,
          config: (input.config ?? {}) as Prisma.InputJsonValue,
          listId: input.listId,
          learnFormat: input.learnFormat,
          cards: {
            create: input.snapshot.cards.map((card) => {
              const perm = savedByPair.get(`${card.question}\0${card.answer}`);
              const linked = perm?.metaData[0];
              const history = perm?.history.length
                ? perm.history
                : card.history;

              return {
                question: card.question,
                answer: card.answer,
                phase: linked?.phase ?? card.phase,
                queueIndex: queueIndexById.get(card.id) ?? null,
                lastReviewed: linked?.lastReviewed ?? card.lastReviewed ?? null,
                nextReview: linked?.nextReview ?? card.nextReview,
                metaData: (linked?.data ??
                  card.metadata) as Prisma.InputJsonObject,
                methodId: card.methodId,
                history:
                  history.length > 0
                    ? {
                        create: history.map((h) => ({
                          cardId: h.cardId ?? undefined,
                          date: h.date,
                          answer: h.answer,
                          grade: h.grade,
                        })),
                      }
                    : undefined,
              };
            }),
          },
        },
        include: {
          cards: {
            include: { history: true },
            orderBy: { queueIndex: "asc" },
          },
        },
      });

      return newSession;
    }),
  syncSession: protectedProcedure
    .input(
      z.object({
        sessionId: z.uuid(),
        config: z.record(z.string(), z.unknown()).optional(),
        snapshot: snapshotZod,
        grader: z.string().optional(),
        queueUpdater: z.string().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const session = await ctx.prisma.learnSession.findFirst({
        where: { id: input.sessionId, userId: ctx.user.id },
        select: { id: true, type: true, methodId: true },
      });
      if (!session) {
        throw new TRPCError({
          message: "Session does not exist",
          code: "NOT_FOUND",
        });
      }
      const queueIndexById = new Map(
        input.snapshot.queue.map((card, idx) => [card.id, idx]),
      );

      await ctx.prisma.$transaction(async (tx) => {
        await tx.learnSession.update({
          where: { id: session.id },
          data: {
            ...(input.config
              ? { config: input.config as Prisma.InputJsonValue }
              : {}),
            ...(input.grader ? { graderId: input.grader } : {}),
            ...(input.queueUpdater
              ? { queueUpdaterId: input.queueUpdater }
              : {}),
          },
        });

        for (const card of input.snapshot.cards) {
          await tx.learnSessionCard.update({
            where: { id: card.id, learnSessionId: session.id },
            data: {
              phase: card.phase,
              queueIndex: queueIndexById.get(card.id) ?? null,
              lastReviewed: card.lastReviewed ?? null,
              nextReview: card.nextReview,
              metaData: card.metadata as Prisma.InputJsonValue,
              history: {
                // we verwijderen eerst de card history om problemen te voorkomen met undo en te veel groeien
                deleteMany: {},
                create: card.history.map((h) => ({
                  cardId: h.cardId ?? card.id,
                  date: h.date,
                  answer: h.answer,
                  grade: h.grade,
                })),
              },
            },
          });
        }

        if (session.type === learnSessionTypes.SPACED) {
          // syncen met de blijvende record over het woord.
          const reviewedCards = input.snapshot.cards.filter(
            (c) => c.history.length > 0,
          );

          for (const card of reviewedCards) {
            const historyCreate = card.history.map((h) => ({
              cardId: h.cardId ?? card.id,
              date: h.date,
              answer: h.answer,
              grade: h.grade,
            }));

            const perm = await tx.userPermanentCardData.upsert({
              where: {
                userId_question_answer: {
                  userId: ctx.user.id,
                  question: card.question,
                  answer: card.answer,
                },
              },
              create: {
                userId: ctx.user.id,
                question: card.question,
                answer: card.answer,
                history: { create: historyCreate },
              },
              update: {
                history: {
                  deleteMany: {},
                  create: historyCreate,
                },
              },
            });

            await tx.linkedMetaData.upsert({
              where: {
                userPermanentCardDataId_method: {
                  userPermanentCardDataId: perm.id,
                  method: session.methodId,
                },
              },
              create: {
                userPermanentCardDataId: perm.id,
                method: session.methodId,
                phase: card.phase,
                lastReviewed: card.lastReviewed ?? null,
                nextReview: card.nextReview,
                data: card.metadata as Prisma.InputJsonValue,
              },
              update: {
                phase: card.phase,
                lastReviewed: card.lastReviewed ?? null,
                nextReview: card.nextReview,
                data: card.metadata as Prisma.InputJsonValue,
              },
            });
          }
        }
      });

      return { ok: true };
    }),
  getLearnSession: protectedProcedure
    .input(
      z.object({
        sessionId: z.uuid(),
      }),
    )
    .query(async ({ input, ctx }) => {
      const session = await ctx.prisma.learnSession.findFirst({
        where: {
          id: input.sessionId,
          userId: ctx.user.id,
        },
        include: {
          cards: {
            include: { history: { orderBy: { date: "asc" } } },
            orderBy: { queueIndex: "asc" },
          },
          list: {
            select: { id: true, name: true },
          },
        },
      });
      if (!session) {
        throw new TRPCError({
          message: "Session does not exist",
          code: "NOT_FOUND",
        });
      }
      return session;
    }),
} satisfies TRPCRouterRecord;
