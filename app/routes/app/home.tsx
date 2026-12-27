import { useMemo } from "react";
import { Link, useOutletContext } from "react-router";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, List, Progress, Text } from "@siemsiem/beerreact";
import { Logo } from "~/components/Logo";
import { getSubjectBySlug } from "~/components/Icons";
import { useFlag } from "~/utils/useFlag";
import { FLAGS } from "~/utils/flags";
import { useTRPC } from "~/utils/trpc/react";

export default function Home() {
  const user = useOutletContext<any>();
  const { t } = useTranslation();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const firstName = user?.name?.split(" ")[0] ?? "";
  const greeting =
    new Date().getHours() < 18
      ? t("startPage:greetingMorning", { name: firstName })
      : t("startPage:greetingEvening", { name: firstName });

  const endOfToday = useMemo(() => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end;
  }, []);

  const fsrsSessions = useQuery(
    trpc.study.getPendingFsrsSessions.queryOptions({ endOfToday }),
  );
  const deleteSession = useMutation(
    trpc.study.deleteSession.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.study.getPendingFsrsSessions.queryKey({ endOfToday }),
        });
      },
    }),
  );

  const testHoi = useFlag(FLAGS.HOI, false);
  const showMcp = useFlag(FLAGS.MCP);

  return (
    <div>
      <div>
        <div>
          <h1>
            {greeting}{" "}
            <Logo style={{ height: "1em", margin: "0", padding: "-10em" }} />
          </h1>

          <p>{t("startPage:description")}</p>

          <section style={{ marginTop: "1.5rem" }}>
            <h4>{t("startPage:fsrsSessions")}</h4>

            {fsrsSessions.isPending ? (
              <Progress />
            ) : fsrsSessions.data && fsrsSessions.data.length > 0 ? (
              <List>
                {fsrsSessions.data.map((session) => {
                  const icon = session.list
                    ? getSubjectBySlug(session.list.toLanguage)?.icon
                    : undefined;
                  return (
                    <li key={session.id}>
                      <Link
                        className="row max"
                        to={`/app/learn/${session.id}`}
                        style={{ color: "inherit", textDecoration: "none" }}
                      >
                        {icon ? (
                          <img
                            className="round"
                            src={icon}
                            alt={session.list?.name ?? ""}
                          />
                        ) : (
                          <i>school</i>
                        )}
                        <div className="max">
                          <div className="large-text">
                            {session.list?.name ??
                              t("startPage:unnamedSession")}
                          </div>
                          <div className="on-surface-variant small-text">
                            {t("startPage:itemsRemaining", {
                              count: session.remainingCount,
                            })}
                          </div>
                        </div>
                      </Link>
                      <Button
                        variant="transparent"
                        shape="circle"
                        icon="delete"
                        aria-label={t("lists:edit:delete")}
                        disabled={deleteSession.isPending}
                        onClick={() =>
                          deleteSession.mutate({ sessionId: session.id })
                        }
                      />
                    </li>
                  );
                })}
              </List>
            ) : (
              <p>{t("startPage:noFsrsSessions")}</p>
            )}
          </section>

          <details style={{ marginTop: "1.5rem" }}>
            <summary>Meer info</summary>
            <p>{JSON.stringify(user)}</p>
          </details>

          {testHoi && <Text as="h2">Hoi</Text>}

          {showMcp && (
            <>
              <Text as="h3">Nieuw: MCP</Text>
              <Text>
                Jij zit in de MCP testgroep! probeer het nu door
                https://Librelearn.nl/mcp toe te voegen aan je clanker
              </Text>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
