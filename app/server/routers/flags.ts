import { TRPCError, type TRPCRouterRecord } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, veryProtectedProcedure } from "~/server/trpc";
import { sendMessageToDiscord } from "~/utils/discord.server";
import { FLAG_IDS } from "~/utils/flags";
import {
  FLAG_ID_REGEX,
  getFlagsForUser,
  isFlagEnabled,
  rollFlagValue,
} from "~/utils/flags.server";

const knownFlagIdSchema = z.enum(FLAG_IDS);

const flagIdSchema = z
  .string()
  .regex(
    FLAG_ID_REGEX,
    "Flag ID moet het formaat YY.MM.DD.feat|fix|AB|event.naam hebben",
  );

function isPrismaCode(err: unknown, code: string) {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === code
  );
}

function assertValidRange(startDate: Date, endDate: Date | null | undefined) {
  if (endDate && endDate < startDate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "endDate mag niet voor startDate liggen",
    });
  }
}

export const flagsRouter = {
  getMyFlags: publicProcedure.query(async ({ ctx }) => {
    return getFlagsForUser(ctx.prisma, ctx.user?.id);
  }),

  getFlag: publicProcedure
    .input(knownFlagIdSchema)
    .query(async ({ ctx, input }) => {
      return isFlagEnabled(ctx.prisma, input, ctx.user?.id);
    }),

  list: veryProtectedProcedure.query(async ({ ctx }) => {
    const [flags, grouped] = await Promise.all([
      ctx.prisma.flag.findMany({ orderBy: { startDate: "desc" } }),
      ctx.prisma.flagAssignment.groupBy({
        by: ["flagId", "value"],
        _count: true,
      }),
    ]);

    const counts = new Map<string, { trueCount: number; falseCount: number }>();
    for (const row of grouped) {
      const entry = counts.get(row.flagId) ?? { trueCount: 0, falseCount: 0 };
      if (row.value) entry.trueCount = row._count;
      else entry.falseCount = row._count;
      counts.set(row.flagId, entry);
    }

    return flags.map((flag) => ({
      ...flag,
      ...(counts.get(flag.id) ?? { trueCount: 0, falseCount: 0 }),
    }));
  }),

  getById: veryProtectedProcedure
    .input(z.string().min(1))
    .query(async ({ ctx, input }) => {
      const flag = await ctx.prisma.flag.findUnique({
        where: { id: input },
        include: {
          assignments: {
            include: { user: { select: { id: true, name: true, email: true } } },
            orderBy: { createdAt: "desc" },
          },
        },
      });
      if (!flag) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Flag niet gevonden" });
      }
      const trueCount = flag.assignments.filter((a) => a.value).length;
      const falseCount = flag.assignments.length - trueCount;
      return { ...flag, trueCount, falseCount };
    }),

  create: veryProtectedProcedure
    .input(
      z.object({
        id: flagIdSchema,
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().nullish(),
        sluitNaarWaneerKlaar: z.boolean().nullish(),
        defaultValue: z.boolean().default(false),
        flipChance: z.number().int().min(0).max(100).default(0),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const startDate = input.startDate ?? new Date();
      assertValidRange(startDate, input.endDate);

      try {
        const created = await ctx.prisma.flag.create({
          data: {
            id: input.id,
            startDate,
            endDate: input.endDate ?? null,
            sluitNaarWaneerKlaar: input.sluitNaarWaneerKlaar ?? null,
            defaultValue: input.defaultValue,
            flipChance: input.flipChance,
          },
        });
        sendMessageToDiscord({
          title: `Flag aangemaakt: ${created.id}`,
          description: `default=${created.defaultValue}, flipChance=${created.flipChance}% door ${ctx.user.name}`,
          color: 0x22c55e,
          timestamp: new Date().toISOString(),
        });
        return created;
      } catch (err) {
        if (isPrismaCode(err, "P2002")) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Er bestaat al een flag met dit ID",
          });
        }
        throw err;
      }
    }),

  update: veryProtectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().nullish(),
        sluitNaarWaneerKlaar: z.boolean().nullish(),
        defaultValue: z.boolean().optional(),
        flipChance: z.number().int().min(0).max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.flag.findUnique({
        where: { id: input.id },
      });
      if (!existing) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Flag niet gevonden" });
      }

      const startDate = input.startDate ?? existing.startDate;
      const endDate =
        input.endDate === undefined ? existing.endDate : input.endDate;
      assertValidRange(startDate, endDate);

      return ctx.prisma.flag.update({
        where: { id: input.id },
        data: {
          ...(input.startDate !== undefined ? { startDate } : {}),
          ...(input.endDate !== undefined ? { endDate } : {}),
          ...(input.sluitNaarWaneerKlaar !== undefined
            ? { sluitNaarWaneerKlaar: input.sluitNaarWaneerKlaar }
            : {}),
          ...(input.defaultValue !== undefined
            ? { defaultValue: input.defaultValue }
            : {}),
          ...(input.flipChance !== undefined
            ? { flipChance: input.flipChance }
            : {}),
        },
      });
    }),

  recalculate: veryProtectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const flag = await ctx.prisma.flag.findUnique({
        where: { id: input.id },
      });
      if (!flag) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Flag niet gevonden" });
      }

      const data =
        flag.flipChance > 0
          ? (await ctx.prisma.user.findMany({ select: { id: true } })).map(
              (u) => ({
                userId: u.id,
                flagId: flag.id,
                value: rollFlagValue(flag, u.id),
              }),
            )
          : [];

      await ctx.prisma.$transaction(async (tx) => {
        await tx.flagAssignment.deleteMany({ where: { flagId: flag.id } });
        if (data.length > 0) {
          await tx.flagAssignment.createMany({ data });
        }
      });

      const trueCount = data.filter((d) => d.value).length;
      const falseCount = data.length - trueCount;
      sendMessageToDiscord({
        title: `Flag herberekend: ${flag.id}`,
        description: `flipChance=${flag.flipChance}%, ${trueCount} aan / ${falseCount} uit door ${ctx.user.name}`,
        color: 0x3b82f6,
        timestamp: new Date().toISOString(),
      });
      return { count: data.length, trueCount, falseCount };
    }),

  reopen: veryProtectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      try {
        const updated = await ctx.prisma.flag.update({
          where: { id: input.id },
          data: { closed: false, closedTo: null },
        });
        sendMessageToDiscord({
          title: `Flag heropend: ${updated.id}`,
          description: `Heropend door ${ctx.user.name}`,
          color: 0x22c55e,
          timestamp: new Date().toISOString(),
        });
        return updated;
      } catch (err) {
        if (isPrismaCode(err, "P2025")) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Flag niet gevonden",
          });
        }
        throw err;
      }
    }),

  close: veryProtectedProcedure
    .input(
      z.object({
        id: z.string().min(1),
        closedTo: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const updated = await ctx.prisma.flag.update({
          where: { id: input.id },
          data: { closed: true, closedTo: input.closedTo },
        });
        sendMessageToDiscord({
          title: `Flag gesloten: ${updated.id}`,
          description: `Gesloten naar ${input.closedTo} door ${ctx.user.name}`,
          color: 0xf59e0b,
          timestamp: new Date().toISOString(),
        });
        return updated;
      } catch (err) {
        if (isPrismaCode(err, "P2025")) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Flag niet gevonden",
          });
        }
        throw err;
      }
    }),

  setUserFlag: veryProtectedProcedure
    .input(
      z.object({
        flagId: z.string().min(1),
        userId: z.string().min(1),
        value: z.boolean().nullable(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.value === null) {
        await ctx.prisma.flagAssignment.deleteMany({
          where: { userId: input.userId, flagId: input.flagId },
        });
        return { flagId: input.flagId, userId: input.userId, value: null };
      }

      try {
        return await ctx.prisma.flagAssignment.upsert({
          where: {
            userId_flagId: { userId: input.userId, flagId: input.flagId },
          },
          create: {
            userId: input.userId,
            flagId: input.flagId,
            value: input.value,
          },
          update: { value: input.value },
        });
      } catch (err) {
        if (isPrismaCode(err, "P2003")) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Flag of gebruiker niet gevonden",
          });
        }
        throw err;
      }
    }),

  delete: veryProtectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      try {
        await ctx.prisma.flag.delete({ where: { id: input.id } });
        sendMessageToDiscord({
          title: `Flag verwijderd: ${input.id}`,
          description: `Verwijderd door ${ctx.user.name}`,
          color: 0xef4444,
          timestamp: new Date().toISOString(),
        });
        return { success: true };
      } catch (err) {
        if (isPrismaCode(err, "P2025")) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Flag niet gevonden",
          });
        }
        throw err;
      }
    }),
} satisfies TRPCRouterRecord;
