import type { PrismaClient } from "../../generated/prisma/client";
import { FLAG_DEFAULTS, type FlagId } from "~/utils/flags";

export const FLAG_ID_REGEX =
  /^\d{2}\.\d{2}\.\d{2}\.(feat|fix|AB|event)\.[a-zA-Z0-9-]+$/;

type FlagRecord = {
  id: string;
  startDate: Date;
  endDate: Date | null;
  closed: boolean;
  closedTo: boolean | null;
  sluitNaarWaneerKlaar: boolean | null;
  defaultValue: boolean;
  flipChance: number;
};

export function getFlagBucket(flagId: string, userId: string): number {
  const input = `${flagId}:${userId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % 100) + 1;
}

export function rollFlagValue(
  flag: Pick<FlagRecord, "id" | "defaultValue" | "flipChance">,
  userId: string,
): boolean {
  if (flag.flipChance <= 0) return flag.defaultValue;
  if (flag.flipChance >= 100) return !flag.defaultValue;
  return getFlagBucket(flag.id, userId) <= flag.flipChance
    ? !flag.defaultValue
    : flag.defaultValue;
}

/**
 * Pure flag evaluation order:
 * 1. closed -> closedTo ?? defaultValue
 * 2. before startDate -> defaultValue; after endDate -> sluitNaarWaneerKlaar ?? defaultValue
 * 3. existing user assignment -> assigned value
 * 4. null -> caller decides (flip from defaultValue via flipChance if userId is present, else defaultValue)
 */
export function resolveFlagValue(
  flag: FlagRecord,
  assignedValue: boolean | undefined,
  now = new Date(),
): boolean | null {
  if (flag.closed) return flag.closedTo ?? flag.defaultValue;
  if (now < flag.startDate) return flag.defaultValue;
  if (flag.endDate && now > flag.endDate) {
    return flag.sluitNaarWaneerKlaar ?? flag.defaultValue;
  }
  if (assignedValue !== undefined) return assignedValue;
  return null;
}

export async function isFlagEnabled(
  prisma: PrismaClient,
  flagId: FlagId,
  userId?: string,
  now = new Date(),
): Promise<boolean> {
  const flag = await prisma.flag.findUnique({
    where: { id: flagId },
    include: {
      assignments: userId
        ? { where: { userId }, select: { value: true }, take: 1 }
        : false,
    },
  });
  if (!flag) return FLAG_DEFAULTS[flagId] ?? false;

  const assigned = userId ? flag.assignments[0]?.value : undefined;
  const resolved = resolveFlagValue(flag, assigned, now);
  if (resolved !== null) return resolved;

  if (!userId || flag.flipChance <= 0) return flag.defaultValue;

  const rolled = rollFlagValue(flag, userId);
  const inserted = await prisma.flagAssignment.createMany({
    data: [{ userId, flagId: flag.id, value: rolled }],
    skipDuplicates: true,
  });
  if (inserted.count === 1) return rolled;

  // Concurrent request assigned this user first; return the persisted value.
  const existing = await prisma.flagAssignment.findUnique({
    where: { userId_flagId: { userId, flagId: flag.id } },
    select: { value: true },
  });
  return existing?.value ?? rolled;
}

export async function getFlagsForUser(
  prisma: PrismaClient,
  userId?: string,
  now = new Date(),
): Promise<Record<FlagId, boolean>> {
  const flags = await prisma.flag.findMany({
    include: {
      assignments: userId
        ? { where: { userId }, select: { value: true }, take: 1 }
        : false,
    },
  });

  const result: Record<FlagId, boolean> = { ...FLAG_DEFAULTS };
  const toInsert: Array<{ userId: string; flagId: string; value: boolean }> =
    [];

  for (const flag of flags) {
    const id = flag.id as FlagId;
    const assigned = userId ? flag.assignments[0]?.value : undefined;
    const resolved = resolveFlagValue(flag, assigned, now);
    if (resolved !== null) {
      result[id] = resolved;
      continue;
    }

    if (!userId || flag.flipChance <= 0) {
      result[id] = flag.defaultValue;
      continue;
    }

    const rolled = rollFlagValue(flag, userId);
    result[id] = rolled;
    toInsert.push({ userId, flagId: flag.id, value: rolled });
  }

  if (userId && toInsert.length > 0) {
    const inserted = await prisma.flagAssignment.createMany({
      data: toInsert,
      skipDuplicates: true,
    });
    if (inserted.count < toInsert.length) {
      const persisted = await prisma.flagAssignment.findMany({
        where: { userId, flagId: { in: toInsert.map((r) => r.flagId) } },
        select: { flagId: true, value: true },
      });
      for (const row of persisted) result[row.flagId as FlagId] = row.value;
    }
  }

  return result;
}
