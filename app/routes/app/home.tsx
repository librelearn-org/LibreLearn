import {
  Badge,
  Box,
  Button,
  Card,
  Grid,
  GridCard,
  Icon,
  Media,
  Progress,
  Row,
  Space,
  StyledIcon,
  Text,
} from "@siemsiem/beerreact";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router";
import { getSubjectBySlug } from "~/components/Icons";
import { Logo } from "~/components/Logo";
import { FLAGS } from "~/utils/flags";
import { useTRPC } from "~/utils/trpc/react";
import { useFlag } from "~/utils/useFlag";
import { learnSessionTypes } from "../../../generated/prisma/enums";

interface DashboardUser {
  name?: string | null;
  email?: string | null;
  role?: string | null;
}

export default function Home() {
  const user = useOutletContext<DashboardUser | undefined>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  const firstName = user?.name?.split(" ")[0] ?? "";
  const hour = new Date().getHours();
  const greeting =
    hour >= 5 && hour < 12
      ? t("startPage:greetingMorning", { name: firstName })
      : hour >= 12 && hour < 18
        ? t("startPage:greetingAfternoon", { name: firstName })
        : t("startPage:greetingEvening", { name: firstName });

  const testHoi = useFlag(FLAGS.HOI, false);
  const showMcp = useFlag(FLAGS.MCP);

  const openSessionsQuery = useQuery(trpc.study.getOpenSessions.queryOptions());
  const listsQuery = useQuery(trpc.learn.getUserLists.queryOptions());
  const openSessions = openSessionsQuery.data ?? [];
  const lists = listsQuery.data ?? [];

  const recentLists = lists.slice(0, 6);

  return (
    <Box padding="large">
      <Card padding="large">
        <Grid space="medium">
          <Grid.Item s={12} m={8} l={8}>
            <Text as="h1" variant="h4" bold>
              {greeting}
            </Text>
            <Space size="tiny" />
            <Text as="p">{t("startPage:description")}</Text>
            <Space size="medium" />
            <Row wrap space="small">
              <Button
                icon="add"
                size="large"
                onClick={() => navigate("/app/lists/edit/new")}
              >
                {t("startPage:newList")}
              </Button>
              <Button
                variant="transparent"
                icon="list_alt"
                size="large"
                onClick={() => navigate("/app/lists/mylists")}
              >
                {t("startPage:viewAllLists")}
              </Button>
            </Row>
          </Grid.Item>
          <Grid.Item
            s={12}
            m={4}
            l={4}
            align={["center", "middle"]}
            displayOn={["m", "l"]}
          >
            <Logo width={220} height={51} />
          </Grid.Item>
        </Grid>
      </Card>

      {(openSessionsQuery.isPending || openSessions.length > 0) && (
        <>
          <Space size="large" />

          <Text as="h2" variant="h5" bold>
            {t("startPage:openSessions")}
          </Text>
          <Space size="small" />

          {openSessionsQuery.isPending ? (
            <Card padding="medium">
              <Progress />
            </Card>
          ) : (
            <Grid space="medium">
              {openSessions.map((session) => {
                const isSpaced = session.type === learnSessionTypes.SPACED;
                const toSubject = session.list?.toLanguage
                  ? getSubjectBySlug(session.list.toLanguage)
                  : undefined;
                const doneCards = Math.max(
                  0,
                  session.totalCards - session.remainingCards,
                );

                return (
                  <GridCard
                    key={session.id}
                    s={12}
                    m={12}
                    l={openSessions.length === 1 ? 12 : 6}
                    padding="no"
                    direction="vertical"
                    space="no"
                  >
                    <Box padding="small">
                      <Grid align="middle" space="small">
                        <Grid.Item s={12} m={7} l={7}>
                          <Row space="small">
                            {toSubject ? (
                              <Media
                                as="img"
                                src={toSubject.icon}
                                alt={t(toSubject.name)}
                                size="small"
                              />
                            ) : (
                              <Icon name={isSpaced ? "psychology" : "bolt"} />
                            )}
                            <Box align="left">
                              <Text as="div" bold>
                                {session.list?.name ??
                                  t("startPage:unnamedSession")}{" "}
                                {isSpaced && (
                                  <Badge
                                    inline
                                    background="green9"
                                    textColor="white"
                                  >
                                    {t("startPage:sessionSpacedLabel")}
                                  </Badge>
                                )}
                              </Text>
                              <Text as="div" size="small">
                                {t("startPage:sessionProgress", {
                                  done: doneCards,
                                  total: session.totalCards,
                                })}
                              </Text>
                            </Box>
                          </Row>
                        </Grid.Item>
                        <Grid.Item s={12} m={5} l={5}>
                          <Row align="right" wrap space="small">
                            <Button
                              icon="play_arrow"
                              size="small"
                              onClick={() =>
                                navigate(`/app/learn/${session.id}`)
                              }
                            >
                              {t("startPage:continueSession")}
                            </Button>
                            {session.list?.id && (
                              <Button
                                variant="transparent"
                                size="small"
                                onClick={() =>
                                  navigate(`/app/lists/${session.list?.id}`)
                                }
                              >
                                {t("startPage:open")}
                              </Button>
                            )}
                          </Row>
                        </Grid.Item>
                      </Grid>
                    </Box>

                    <Progress
                      value={doneCards}
                      max={Math.max(1, session.totalCards)}
                      margin="no"
                    />
                  </GridCard>
                );
              })}
            </Grid>
          )}
        </>
      )}

      <Space size="large" />

      <Grid align="middle">
        <Grid.Item s={7} m={8} l={8}>
          <Text as="h2" variant="h5" bold>
            {t("startPage:yourLists")}
          </Text>
        </Grid.Item>
        {lists.length > 0 && (
          <Grid.Item s={5} m={4} l={4} align="right">
            <Button
              variant="transparent"
              icon="chevron_right"
              onClick={() => navigate("/app/lists/mylists")}
            >
              {t("startPage:viewAllLists")}
            </Button>
          </Grid.Item>
        )}
      </Grid>

      <Space size="small" />

      {listsQuery.isPending ? (
        <Card padding="large">
          <Progress />
        </Card>
      ) : recentLists.length === 0 ? (
        <Card padding="large" align="center">
          <StyledIcon icon="menu_book" />
          <Space size="small" />
          <Text as="h3" variant="h6" bold>
            {t("startPage:emptyTitle")}
          </Text>
          <Space size="tiny" />
          <Text as="p">{t("startPage:emptySubtitle")}</Text>
          <Space size="medium" />
          <Button icon="add" onClick={() => navigate("/app/lists/edit/new")}>
            {t("startPage:createFirstList")}
          </Button>
        </Card>
      ) : (
        <Grid space="medium">
          {recentLists.map((list) => {
            const toSubject = getSubjectBySlug(list.toLanguage);
            const wordCount = list.listItems?.length ?? 0;

            const handlePreload = () => {
              queryClient.prefetchQuery(
                trpc.learn.getList.queryOptions({ id: list.id }),
              );
            };

            return (
              <GridCard
                key={list.id}
                s={12}
                m={12}
                l={6}
                padding="small"
                onMouseEnter={handlePreload}
                onFocus={handlePreload}
              >
                <Grid align="middle" space="small">
                  <Grid.Item s={12} m={7} l={7}>
                    <Row space="small">
                      {toSubject ? (
                        <Media
                          as="img"
                          src={toSubject.icon}
                          alt={t(toSubject.name)}
                          size="small"
                        />
                      ) : (
                        <Icon name="list" />
                      )}
                      <Box align="left">
                        <Text as="div" bold>
                          {list.name}
                        </Text>
                        <Text as="div" size="small">
                          {t("startPage:wordCount", { count: wordCount })}
                        </Text>
                      </Box>
                    </Row>
                  </Grid.Item>
                  <Grid.Item s={12} m={5} l={5}>
                    <Row align="right" wrap space="small">
                      <Button
                        icon="play_arrow"
                        size="small"
                        onClick={() => navigate(`/app/learn/new/${list.id}`)}
                      >
                        {t("startPage:learn")}
                      </Button>
                      <Button
                        variant="transparent"
                        size="small"
                        onClick={() => navigate(`/app/lists/${list.id}`)}
                      >
                        {t("startPage:open")}
                      </Button>
                    </Row>
                  </Grid.Item>
                </Grid>
              </GridCard>
            );
          })}
        </Grid>
      )}

      {testHoi && (
        <>
          <Space size="medium" />
          <Card padding="medium">
            <Row space="small">
              <Icon name="waving_hand" />
              <Text as="h2" variant="h6" bold>
                Hoi
              </Text>
            </Row>
          </Card>
        </>
      )}

      {showMcp && (
        <>
          <Space size="medium" />
          <Card padding="medium">
            <Row space="medium">
              <Icon name="hub" />
              <Box align="left">
                <Text as="h3" variant="h6" bold>
                  {t("startPage:mcpTitle")}
                </Text>
                <Text as="p">{t("startPage:mcpDescription")}</Text>
              </Box>
            </Row>
          </Card>
        </>
      )}
    </Box>
  );
}
