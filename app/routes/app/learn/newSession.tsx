import { Button, Card, Progress, Slider, Space } from "@siemsiem/beerreact";
import Learnlib, {
  type CardState,
  globalModuleTracker,
  Phase,
  upgradeTools,
} from "@siemsiem/learnlib";
import { useMutation, useQuery } from "@tanstack/react-query";
import ui from "beercss";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { getSubjectBySlug } from "~/components/Icons";
import {
  LearnSettings,
  type SelectedLearnModules,
} from "~/components/learn/LearnSettings";
import { toStartCompat } from "~/components/learn/learnSyncHelper";
import { useTRPC } from "~/utils/trpc/react";
import { learnFormat } from "../../../../generated/prisma/enums";
import type { Route } from "./+types/newSession";

type PlanMode = "all" | "targetDate" | "perDay";

interface SessionSetupState {
  format: learnFormat;
  modules: SelectedLearnModules;
  planMode: PlanMode;
  targetDays: number;
  wordsPerDay: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function shuffleCards(cards: CardState[]): CardState[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createLearnlibFromState(
  listItems: Array<{ id: string; vraag: string; antwoord: string }>,
  state: SessionSetupState,
  savedStates: Array<{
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
  }> = [],
): Learnlib {
  const { methodId, graderId, queueUpdaterId } = state.modules;
  const method = globalModuleTracker.getMethod(methodId);
  const isSpaced = method?.capabilities?.type === "spaced";

  const baseCards: CardState[] = listItems.map((card) =>
    upgradeTools.upgradeCard({
      ...card,
      methodId,
    }),
  );

  if (!isSpaced) {
    return new Learnlib({
      cards: baseCards,
      method: methodId,
      grader: graderId,
      queueUpdater: queueUpdaterId,
    });
  }

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const savedByPair = new Map(
    savedStates.map((s) => [`${s.question}\0${s.answer}`, s]),
  );

  const existingCards: CardState[] = [];
  const unscheduledBase: CardState[] = [];

  for (const card of baseCards) {
    const saved = savedByPair.get(`${card.question}\0${card.answer}`);
    if (saved) {
      existingCards.push(
        upgradeTools.upgradeCard({
          id: card.id,
          question: card.question,
          answer: card.answer,
          methodId,
          phase: saved.phase,
          lastReviewed: saved.lastReviewed ?? undefined,
          nextReview: saved.nextReview,
          metaData: saved.metaData,
          history: saved.history,
        }),
      );
    } else {
      unscheduledBase.push(card);
    }
  }

  let newlyScheduled: CardState[] = [];
  if (unscheduledBase.length > 0) {
    if (state.planMode === "targetDate") {
      const cooldown = Math.min(2, Math.floor(state.targetDays / 3));
      newlyScheduled = upgradeTools.scheduleIntroductions(unscheduledBase, {
        days: state.targetDays,
        cooldown,
        startDate: startOfToday,
      });
    } else if (state.planMode === "perDay") {
      newlyScheduled = upgradeTools.scheduleIntroductionsSimple(
        unscheduledBase,
        {
          countPerDay: Math.max(1, state.wordsPerDay),
          startDate: startOfToday,
        },
      );
    } else {
      newlyScheduled = unscheduledBase.map((card) => ({
        ...card,
        phase: Phase.NotIntroduced,
        nextReview: startOfToday,
      }));
    }
  }

  const newlyScheduledById = new Map(newlyScheduled.map((c) => [c.id, c]));
  const existingById = new Map(existingCards.map((c) => [c.id, c]));
  const scheduledCards = baseCards.map(
    (c) => existingById.get(c.id) ?? newlyScheduledById.get(c.id) ?? c,
  );

  const todayQueue = shuffleCards(
    scheduledCards.filter(
      (card) => card.nextReview.getTime() <= endOfToday.getTime(),
    ),
  );

  return new Learnlib({
    cards: {
      cards: scheduledCards,
      queue: todayQueue,
      queueState: {
        current: todayQueue[0] ?? null,
        isDone: todayQueue.length === 0,
        initialCount: scheduledCards.length,
        progress: 0,
      },
    },
    method: methodId,
    grader: graderId,
    queueUpdater: queueUpdaterId,
  });
}

export default function NewSessionPage({ params }: Route.ComponentProps) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const listId = params.listId || "";

  const list = useQuery(
    trpc.learn.getList.queryOptions(
      { id: listId },
      { enabled: Boolean(listId) },
    ),
  );

  const availableMethods = useMemo(() => globalModuleTracker.getMethods(), []);
  const availableGraders = useMemo(
    () => globalModuleTracker.getGradeMakers(),
    [],
  );
  const spacedMethod = useMemo(
    () => availableMethods.find((m) => m.capabilities?.type === "spaced"),
    [availableMethods],
  );
  const sessionMethod = useMemo(
    () => availableMethods.find((m) => m.capabilities?.type === "session"),
    [availableMethods],
  );
  const defaultGraderId =
    availableGraders.find((g) => g.id !== "noGradeMaker")?.id ??
    availableGraders[0]?.id ??
    "basic";
  const askMeGraderId =
    availableGraders.find((g) => g.id === "noGradeMaker")?.id ??
    defaultGraderId;

  const [sessionSetup, setSessionSetup] = useState<SessionSetupState>(() => ({
    format: learnFormat.leren,
    modules: {
      methodId: sessionMethod?.id ?? availableMethods[0]?.id ?? "simple",
      graderId: defaultGraderId,
      queueUpdaterId: globalModuleTracker.getQueueUpdaters()[0]?.id ?? "simple",
    },
    planMode: "all",
    targetDays: 9,
    wordsPerDay: 5,
  }));
  const [error, setError] = useState<string | null>(null);

  const activeMethod = useMemo(
    () =>
      availableMethods.find((m) => m.id === sessionSetup.modules.methodId) ??
      availableMethods[0],
    [availableMethods, sessionSetup.modules.methodId],
  );

  const isSpaced = activeMethod?.capabilities?.type === "spaced";

  const spacedState = useQuery(
    trpc.study.getSpacedListState.queryOptions(
      { listId, methodId: sessionSetup.modules.methodId },
      { enabled: Boolean(listId) && isSpaced },
    ),
  );

  const mkSession = useMutation({
    ...trpc.study.startSession.mutationOptions(),
    onSuccess(data) {
      navigate(`/app/learn/${data.id}`);
    },
    onError(err) {
      setError(err.message);
    },
  });

  // Sync BeerCSS slider visuals after render
  useEffect(() => {
    ui();
  });

  const totalWords = list.data?.listItems.length ?? 0;

  const handleSelectStrategy = (mode: "spaced" | "session") => {
    const targetMethod = mode === "spaced" ? spacedMethod : sessionMethod;
    if (!targetMethod) return;
    setSessionSetup((prev) => ({
      ...prev,
      modules: {
        ...prev.modules,
        methodId: targetMethod.id,
        graderId: mode === "spaced" ? askMeGraderId : defaultGraderId,
      },
    }));
  };

  const lib = useMemo(() => {
    if (!list.data?.listItems?.length) return null;
    if (isSpaced && spacedState.isPending) return null;
    return createLearnlibFromState(
      list.data.listItems,
      sessionSetup,
      isSpaced ? (spacedState.data ?? []) : [],
    );
  }, [
    list.data,
    sessionSetup,
    isSpaced,
    spacedState.isPending,
    spacedState.data,
  ]);

  const todayCount = lib?.queue.length ?? 0;
  const nextReviewDate = useMemo(() => {
    if (!lib || todayCount > 0 || lib.cards.length === 0) return null;
    let earliest: Date | null = null;
    for (const card of lib.cards) {
      if (!earliest || card.nextReview.getTime() < earliest.getTime()) {
        earliest = card.nextReview;
      }
    }
    return earliest;
  }, [lib, todayCount]);

  const unscheduledCount = useMemo(() => {
    if (!list.data?.listItems?.length || !isSpaced) return totalWords;
    const savedSet = new Set(
      (spacedState.data ?? []).map((s) => `${s.question}\0${s.answer}`),
    );
    return list.data.listItems.filter(
      (i) => !savedSet.has(`${i.vraag}\0${i.antwoord}`),
    ).length;
  }, [list.data, isSpaced, spacedState.data, totalWords]);

  const dateLocale = i18n.language?.startsWith("nl") ? "nl-NL" : "en-US";
  const formatDateDaysFromNow = (days: number) =>
    new Date(Date.now() + days * DAY_MS).toLocaleDateString(dateLocale, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });

  const targetCooldown = Math.min(2, Math.floor(sessionSetup.targetDays / 3));
  const targetIntroDays = Math.max(1, sessionSetup.targetDays - targetCooldown);
  const targetPerDay = Math.max(
    1,
    Math.ceil(unscheduledCount / targetIntroDays),
  );

  const perDayIntroDays = Math.max(
    1,
    Math.ceil(unscheduledCount / Math.max(1, sessionSetup.wordsPerDay)),
  );
  const perDayBuffer = unscheduledCount > 0 ? 2 : 0;
  const perDayTotalDays = perDayIntroDays + perDayBuffer;

  const handleStartSession = () => {
    if (!lib || totalWords === 0) return;
    setError(null);
    mkSession.mutate(toStartCompat(lib, sessionSetup.format, isSpaced, listId));
  };

  const subjectIcon = list.data?.toLanguage
    ? getSubjectBySlug(list.data.toLanguage)?.icon
    : undefined;

  return (
    <main className="responsive">
      <div className="large-width" style={{ margin: "0 auto" }}>
        <nav>
          <Button
            variant="transparent"
            icon="arrow_back"
            onClick={() =>
              navigate(listId ? `/app/lists/${listId}` : "/app/lists/mylists")
            }
          >
            {t("sessionStart:backToList")}
          </Button>
        </nav>

        <Space size="small-space" />

        {!listId ? (
          <Card>
            <div className="center-align padding">
              <i className="extra error-text">error</i>
              <p className="error-text">{t("sessionStart:missingListId")}</p>
            </div>
          </Card>
        ) : list.isPending ? (
          <Card>
            <div className="center-align padding">
              <Progress />
              <Space size="small-space" />
              <p className="secondary-text">{t("sessionStart:loadingList")}</p>
            </div>
          </Card>
        ) : !list.data ? (
          <Card>
            <div className="center-align padding">
              <i className="extra error-text">search_off</i>
              <p className="error-text">{t("sessionStart:listNotFound")}</p>
            </div>
          </Card>
        ) : (
          <>
            {/* Header Card */}
            <Card className="no-elevate">
              <nav className="no-space">
                {subjectIcon && (
                  <img
                    src={subjectIcon}
                    alt=""
                    style={{
                      height: "2rem",
                      width: "2rem",
                      marginRight: "0.75rem",
                    }}
                    className="round"
                  />
                )}
                <div className="max">
                  <h2 style={{ margin: 0 }}>{list.data.name}</h2>
                </div>
                <span className="chip small">
                  <i>quiz</i>
                  <span>
                    {t("sessionStart:questionCount", { count: totalWords })}
                  </span>
                </span>
              </nav>

              {totalWords === 0 && (
                <>
                  <Space />
                  <div className="center-align padding">
                    <p className="secondary-text">
                      {t("sessionStart:emptyList")}
                    </p>
                    <Space size="small-space" />
                    <Button
                      icon="edit"
                      onClick={() =>
                        navigate(`/app/lists/edit/${list.data.id}`)
                      }
                    >
                      {t("sessionStart:editList")}
                    </Button>
                  </div>
                </>
              )}
            </Card>

            {totalWords > 0 && (
              <>
                <Space />

                {/* Step 1 & 2 */}

                <div className="grid">
                  {(
                    [
                      {
                        value: learnFormat.leren,
                        icon: "keyboard",
                        title: t("sessionStart:formatLeren"),
                        desc: t("sessionStart:formatLerenDesc"),
                      },
                      {
                        value: learnFormat.gedachten,
                        icon: "style",
                        title: t("sessionStart:formatGedachten"),
                        desc: t("sessionStart:formatGedachtenDesc"),
                      },
                    ] as const
                  ).map((opt) => {
                    const active = sessionSetup.format === opt.value;
                    return (
                      <div key={opt.value} className="s12 m6">
                        <Card
                          color={active ? "primary-container" : "default"}
                          onClick={() =>
                            setSessionSetup((prev) => ({
                              ...prev,
                              format: opt.value,
                            }))
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSessionSetup((prev) => ({
                                ...prev,
                                format: opt.value,
                              }));
                            }
                          }}
                          style={{
                            cursor: "pointer",
                            height: "100%",
                            margin: 0,
                          }}
                        >
                          <i>{opt.icon}</i>
                          <h6 style={{ margin: "0.35rem 0 0.25rem" }}>
                            {opt.title}
                          </h6>
                          <p
                            className="small-text secondary-text"
                            style={{ margin: 0 }}
                          >
                            {opt.desc}
                          </p>
                        </Card>
                      </div>
                    );
                  })}
                </div>
                <hr className="margin" />
                <div className="grid">
                  {spacedMethod && (
                    <div className="s12 m6">
                      <Card
                        color={isSpaced ? "primary-container" : "default"}
                        onClick={() => handleSelectStrategy("spaced")}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleSelectStrategy("spaced");
                          }
                        }}
                        style={{
                          cursor: "pointer",
                          height: "100%",
                          margin: 0,
                        }}
                      >
                        <nav className="no-space">
                          <h6 className="max" style={{ margin: 0 }}>
                            {t("sessionStart:strategySpaced")}
                          </h6>
                        </nav>
                        <Space size="small-space" />
                        <p
                          className="small-text secondary-text"
                          style={{ margin: 0 }}
                        >
                          {t("sessionStart:strategySpacedDesc")}
                        </p>
                      </Card>
                    </div>
                  )}

                  {sessionMethod && (
                    <div className={spacedMethod ? "s12 m6" : "s12"}>
                      <Card
                        color={!isSpaced ? "primary-container" : "default"}
                        onClick={() => handleSelectStrategy("session")}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleSelectStrategy("session");
                          }
                        }}
                        style={{
                          cursor: "pointer",
                          height: "100%",
                          margin: 0,
                        }}
                      >
                        <nav className="no-space">
                          <h6 className="max" style={{ margin: 0 }}>
                            {t("sessionStart:strategySession")}
                          </h6>
                        </nav>
                        <Space size="small-space" />
                        <p
                          className="small-text secondary-text"
                          style={{ margin: 0 }}
                        >
                          {t("sessionStart:strategySessionDesc")}
                        </p>
                      </Card>
                    </div>
                  )}
                </div>

                {/* Spaced Repetition settings (FSRS / SM-2 / userscripts) */}
                {isSpaced && (
                  <>
                    <Space />
                    <Card style={{ margin: 0 }}>
                      {/* Introduction schedule / Target date */}
                      <nav className="no-space">
                        <strong className="max">
                          {t("sessionStart:planTitle")}
                        </strong>
                      </nav>

                      <Space size="small-space" />

                      <nav
                        className="scroll no-space"
                        style={{ gap: "0.5rem" }}
                      >
                        {(
                          [
                            {
                              id: "all",
                              icon: "bolt",
                              label: t("sessionStart:planModeAll"),
                            },
                            {
                              id: "targetDate",
                              icon: "event",
                              label: t("sessionStart:planModeTargetDate"),
                            },
                            {
                              id: "perDay",
                              icon: "speed",
                              label: t("sessionStart:planModePerDay"),
                            },
                          ] as const
                        ).map((mode) => (
                          <Button
                            key={mode.id}
                            type="button"
                            variant={
                              sessionSetup.planMode === mode.id
                                ? "primary"
                                : "transparent"
                            }
                            icon={mode.icon}
                            onClick={() =>
                              setSessionSetup((prev) => ({
                                ...prev,
                                planMode: mode.id,
                              }))
                            }
                          >
                            {mode.label}
                          </Button>
                        ))}
                      </nav>

                      <Space size="small-space" />

                      {sessionSetup.planMode === "all" && (
                        <p
                          className="small-text secondary-text"
                          style={{ margin: 0 }}
                        >
                          {t("sessionStart:planAllDesc", {
                            count: todayCount,
                          })}
                        </p>
                      )}

                      {sessionSetup.planMode === "targetDate" && (
                        <>
                          <nav className="no-space">
                            <span className="small-text secondary-text max">
                              {t("sessionStart:planTargetDaysLabel", {
                                days: sessionSetup.targetDays,
                                date: formatDateDaysFromNow(
                                  sessionSetup.targetDays,
                                ),
                              })}
                            </span>
                          </nav>
                          <Slider
                            min={3}
                            max={30}
                            step={1}
                            value={sessionSetup.targetDays}
                            onChange={(e) => {
                              const next = Number(e.currentTarget.value);
                              setSessionSetup((prev) => ({
                                ...prev,
                                targetDays: next,
                              }));
                            }}
                          />
                          <p className="small-text" style={{ margin: 0 }}>
                            {t("sessionStart:planTargetSummary", {
                              perDay: targetPerDay,
                              introDays: targetIntroDays,
                              buffer: targetCooldown,
                            })}
                          </p>
                        </>
                      )}

                      {sessionSetup.planMode === "perDay" && (
                        <>
                          <nav className="no-space">
                            <span className="small-text secondary-text max">
                              {t("sessionStart:planPerDayLabel", {
                                perDay: sessionSetup.wordsPerDay,
                              })}
                            </span>
                          </nav>
                          <Slider
                            min={1}
                            max={Math.max(25, Math.min(50, totalWords))}
                            step={1}
                            value={sessionSetup.wordsPerDay}
                            onChange={(e) => {
                              const next = Number(e.currentTarget.value);
                              setSessionSetup((prev) => ({
                                ...prev,
                                wordsPerDay: next,
                              }));
                            }}
                          />
                          <p className="small-text" style={{ margin: 0 }}>
                            {t("sessionStart:planPerDaySummary", {
                              totalDays: perDayTotalDays,
                              date: formatDateDaysFromNow(perDayTotalDays),
                              buffer: perDayBuffer,
                            })}
                          </p>
                        </>
                      )}
                    </Card>
                  </>
                )}

                <Space />

                {/* Collapsible Advanced Module Settings */}
                <details>
                  <summary
                    className="small-text secondary-text"
                    style={{ cursor: "pointer", userSelect: "none" }}
                  >
                    {t("sessionStart:advancedTitle")}
                  </summary>
                  <Space size="small-space" />
                  <Card style={{ margin: 0 }}>
                    <LearnSettings
                      lib={lib}
                      selectedModules={sessionSetup.modules}
                      onModulesChange={(modules) =>
                        setSessionSetup((prev) => ({ ...prev, modules }))
                      }
                    />
                  </Card>
                </details>

                <Space />

                <Button
                  onClick={handleStartSession}
                  disabled={
                    mkSession.isPending ||
                    (isSpaced && spacedState.isPending) ||
                    !lib ||
                    todayCount === 0
                  }
                  icon="play_arrow"
                  size="large"
                  responsive
                >
                  {mkSession.isPending
                    ? t("sessionStart:startingSession")
                    : isSpaced
                      ? t("sessionStart:startSessionToday", {
                          count: todayCount,
                        })
                      : t("sessionStart:startSession")}
                </Button>

                {isSpaced &&
                  !spacedState.isPending &&
                  todayCount === 0 &&
                  nextReviewDate && (
                    <>
                      <Space size="small-space" />
                      <p
                        className="small-text secondary-text center-align"
                        style={{ margin: 0 }}
                      >
                        {t("sessionStart:nothingDueToday", {
                          date: nextReviewDate.toLocaleDateString(dateLocale, {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                          }),
                        })}
                      </p>
                    </>
                  )}

                {mkSession.isPending && (
                  <>
                    <Space size="small-space" />
                    <Progress />
                  </>
                )}

                {error && (
                  <>
                    <Space size="small-space" />
                    <p className="error-text" style={{ margin: 0 }}>
                      <strong>{t("sessionStart:errorPrefix")}</strong> {error}
                    </p>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
