import { useTRPC } from "~/utils/trpc/react";
import type { Route } from "./+types/learn";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore } from "react";
import Learnlib, { Grade, upgradeTools, type CardState } from "@siemsiem/learnlib";
import { Button, Card, Progress } from "@siemsiem/beerreact";
import { LearnSettings } from "~/components/learn/LearnSettings";
import { useNavigate } from "react-router";
import { toLearnLib } from "~/components/learn/learnSyncHelper";


export type flowStatus = "DONE" | "USER-INPUTING" | "WRONG" | "GRADE-ASK"
export default function learnLibLoader({ params }: Route.ComponentProps) {
  const trpc = useTRPC();
  const unmappedSessionData = useQuery(trpc.study.getLearnSession.queryOptions({
    sessionId: params.sessionId
  }))
  const lib = useMemo(() => {
    if (unmappedSessionData.data == undefined) { return }
    return toLearnLib(unmappedSessionData.data)
  }, [unmappedSessionData.data])

  return (
    <div>
      {unmappedSessionData.isPending || lib == undefined ? <Progress></Progress> : <LearnSessionView lib={lib} sessionId={params.sessionId}></LearnSessionView>}
    </div>
  );
}
function LearnSessionView({
  lib,
  sessionId,
}: {
  lib: Learnlib;
  sessionId: string;
}) {
  const [flowState, setFlowState] = useState("DONE" as flowStatus)
  const state = useSyncExternalStore(lib.subscribe, lib.getSnapshot)
  return (
    <div>
      <h1>{state.queueState.current?.question}</h1>
      {state.queueState.current?.answer}
      <Button onClick={() => { lib.answer("hoi") }}>Next</Button>
    </div>
  )
}
