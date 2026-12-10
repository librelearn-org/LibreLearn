import { Button, Card, Input, Progress, Space } from "@siemsiem/beerreact";
import type Learnlib from "@siemsiem/learnlib";
import { checkAnswer, Grade, Phase } from "@siemsiem/learnlib";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toLearnLib } from "~/components/learn/learnSyncHelper";
import { useTRPC } from "~/utils/trpc/react";
import type { Route } from "./+types/learn";
import { learnFormat } from "../../../../generated/prisma/enums";

export type flowStatus = "DONE" | "USER-INPUTING" | "WRONG" | "GRADE-ASK" | "INTRODUCING" | "REVEALING";

export default function LearnLibLoader({ params }: Route.ComponentProps) {
  const trpc = useTRPC();
  const sessionId = params.sessionId ?? "";
  const unmappedSessionData = useQuery(
    trpc.study.getLearnSession.queryOptions(
      { sessionId },
      { enabled: Boolean(sessionId), refetchOnWindowFocus: false },
    ),
  );
  const lib = useMemo(() => {
    if (unmappedSessionData.data === undefined) return;
    return toLearnLib(unmappedSessionData.data);
  }, [unmappedSessionData.data]);

  return (
    <div className="responsive">
      {unmappedSessionData.isPending || lib === undefined ? (
        <Progress />
      ) : (
        <LearnSessionView
          key={sessionId}
          lib={lib}
          sessionId={sessionId}
          listId={unmappedSessionData.data?.listId ?? undefined}
          format={unmappedSessionData.data?.learnFormat}
        />
      )}
    </div>
  );
}

function LearnSessionView({
  lib,
  sessionId,
  listId,
  format
}: {
  lib: Learnlib;
  sessionId: string;
  listId?: string;
  format?: learnFormat;
}) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const state = useSyncExternalStore(lib.subscribe, lib.getSnapshot);
  const [flowState, setFlowState] = useState<flowStatus>(() =>
    lib.getSnapshot().queueState.isDone ? "DONE" : "USER-INPUTING",
  );

  const [answer, setAnswer] = useState("");
  const [submittedAnswer, setSubmittedAnswer] = useState("");

  const syncSession = useMutation(trpc.study.syncSession.mutationOptions());

  const syncProgress = () => {
    syncSession.mutate({
      sessionId,
      snapshot: lib.getSnapshot(),
      config: JSON.parse(lib.getConfigJson()),
      grader: lib.grader.id,
      queueUpdater: lib.queueUpdater.id,
    });
  };

  const current = state.queueState.current;
  const isDone = state.queueState.isDone || flowState === "DONE" || !current;

  const submitAnswer = (userAnswer: string, gradeOverwrite?: Grade) => {
    lib.answer(userAnswer, gradeOverwrite);
    setAnswer("");
    setSubmittedAnswer("");
    setFlowState(
      lib.getSnapshot().queueState.isDone ? "DONE" : "USER-INPUTING",
    );
    syncProgress();
  };

  const gedachtenSubmit = (grade: Grade) => {
    if (lib.grader.id === "noGradeMaker") {
      setSubmittedAnswer(answer);
      setFlowState("GRADE-ASK");
      return;
    }

    submitAnswer("n/a", grade);
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || flowState !== "USER-INPUTING") return;

    if (current.phase === Phase.NotIntroduced) {
      lib.markIntroduced();
      setAnswer("");
      syncProgress();
      return;
    }

    if (format == "gedachten") {
      setFlowState("REVEALING");
      return;
    }

    const isCorrect = checkAnswer(current.answer, answer, lib.checkConfig);
    if (!isCorrect) {
      setSubmittedAnswer(answer);
      setFlowState("WRONG");
      return;
    }

    if (lib.grader.id === "noGradeMaker") {
      setSubmittedAnswer(answer);
      setFlowState("GRADE-ASK");
      return;
    }

    submitAnswer(answer);
  };

  if (isDone) {
    return (
      <Card className="center-align">
        {lib.method.capabilities.type == "session" ? <>
          <h3>{t("learn:congratsTitle")}</h3>
          <p>{t("learn:congratsDescription")}</p>
        </> : <>
          <h3>{t("learn:congratsTitleFSRS")}</h3>
          <p>{t("learn:congratsDescriptionFSRS")}</p>
        </>}
        <Space size="small-space" />
        <nav className="center-align">
          <Button
            onClick={() =>
              navigate(listId ? `/app/lists/${listId}` : "/app/home")
            }
          >
            {t("learn:backToList")}
          </Button>
          {lib.method.capabilities.type == "session" ? <>
            <Button onClick={() => { lib.reset() }}>{t("learn:learnAgain")}</Button>
          </> : <>
            <Button onClick={() => { alert("TODO: make this work") }}>{t("learn:learnAgainFSRS")}</Button>
          </>}
        </nav>
      </Card>
    );
  }

  return (
    <div>
      <progress value={state.queueState.progress * 100} max={100} />
      <Space size="small-space" />
      <Card className="center-align">
        <nav className="center-align">
          <h3>{current.question}</h3>
          {(format == "gedachten" && flowState == "REVEALING") && <><h3>{current.answer}</h3></>}
        </nav>

        {current.phase === Phase.NotIntroduced ? (
          <div>
            <p className="secondary-text">{current.answer}</p>
            <Space size="small-space" />
            <Button
              onClick={() => {
                lib.markIntroduced();
                syncProgress();
              }}
            >
              {t("learn:continue")}
            </Button>
          </div>
        ) : flowState === "USER-INPUTING" ? (
          <form onSubmit={handleSubmit}>
            <nav className="flex small-space center-align">
              {format !== "gedachten" &&
                <Input
                  key={current.id}
                  value={answer}
                  onChange={(e) => setAnswer(e.currentTarget.value)}
                  placeholder={t("learn:placeholder")}
                  autoFocus
                />
              }
              <Button
                type="submit"
                icon="arrow_right_alt"
                shape="circle"
                size="large"
              />
            </nav>
          </form>
        ) : flowState === "WRONG" ? (
          <div>
            <p className="error-text">{t("learn:incorrect")}</p>
            <p>
              <strong>{t("learn:yourAnswer")}:</strong>{" "}
              {submittedAnswer || t("learn:noAnswer")}
            </p>
            <p>
              <strong>{t("learn:correctAnswer")}:</strong> {current.answer}
            </p>
            <Space size="small-space" />
            <nav className="center-align">
              <Button
                onClick={() => submitAnswer(submittedAnswer, Grade.Incorrect)}
              >
                {t("learn:continue")}
              </Button>
              <Button
                variant="transparent"
                onClick={() => {
                  if (lib.grader.id === "noGradeMaker") {
                    setFlowState("GRADE-ASK");
                  } else {
                    submitAnswer(submittedAnswer, Grade.Good);
                  }
                }}
              >
                {t("learn:overrideCorrect")}
              </Button>
            </nav>
          </div>
        ) : flowState === "REVEALING" ? (
          <div>
            <p>{t("learn:howWellDidYouKnow")}</p>
            <nav className="center-align">
              <Button
                variant="transparent"
                onClick={() => gedachtenSubmit(Grade.Incorrect)}
              >{t("learn:dontKnow")}</Button>
              <Button
                onClick={() => gedachtenSubmit(Grade.Good)}
              >{t("learn:know")}</Button>
            </nav>
          </div>
        ) : (
          <div>
            <p>{t("learn:howWellDidYouKnow")}</p>
            <Space size="small-space" />
            <nav className="center-align">
              <Button
                variant="transparent"
                onClick={() => submitAnswer(submittedAnswer, Grade.Hard)}
              >
                {t("learn:gradeHard")}
              </Button>
              <Button onClick={() => submitAnswer(submittedAnswer, Grade.Good)}>
                {t("learn:gradeGood")}
              </Button>
              <Button
                variant="transparent"
                onClick={() => submitAnswer(submittedAnswer, Grade.Easy)}
              >
                {t("learn:gradeEasy")}
              </Button>
            </nav>
          </div>
        )}
      </Card>
    </div>
  );
}
