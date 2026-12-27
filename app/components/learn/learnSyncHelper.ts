import Learnlib, { upgradeTools } from "@siemsiem/learnlib";
import type { inferProcedureInput, inferProcedureOutput } from "@trpc/server";
import type { AppRouter } from "~/server/main";
import type { learnFormat } from "../../../generated/prisma/enums";

export function toStartCompat(
  lib: Learnlib,
  format: learnFormat,
  space: boolean,
  listId?: string,
): inferProcedureInput<AppRouter["study"]["startSession"]> {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  return {
    snapshot: lib.getSnapshot(),
    learnFormat: format,
    config: JSON.parse(lib.getConfigJson()),
    isSpaced: space,
    ...(space ? { endOfToday } : {}),
    method: lib.method.id,
    grader: lib.grader.id,
    queueUpdater: lib.queueUpdater.id,
    listId,
  };
}

export function toLearnLib(
  data: inferProcedureOutput<AppRouter["study"]["getLearnSession"]>,
): Learnlib {
  const pairs = data.cards.map(
    (card) => [card.queueIndex, upgradeTools.upgradeCard(card)] as const,
  );
  const cards = pairs.map(([, card]) => card);
  const queued = pairs
    .filter(([idx]) => idx !== null)
    .sort(([a], [b]) => (a as number) - (b as number))
    .map(([, card]) => card);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const queue =
    queued.length > 0
      ? queued
      : data.type === "SPACED"
        ? cards.filter(
            (card) => card.nextReview.getTime() <= endOfToday.getTime(),
          )
        : [];
  const configs =
    typeof data.config === "string"
      ? JSON.parse(data.config)
      : data.config &&
          typeof data.config === "object" &&
          !Array.isArray(data.config)
        ? (data.config as Record<string, unknown>)
        : undefined;

  return new Learnlib({
    cards: {
      cards,
      queue,
      queueState: {
        current: queue[0] ?? null,
        isDone: queue.length === 0,
        initialCount: cards.length,
        progress:
          cards.length > 0 ? (cards.length - queue.length) / cards.length : 0,
      },
    },
    method: data.methodId,
    grader: data.graderId,
    queueUpdater: data.queueUpdaterId,
    configs,
  });
}
