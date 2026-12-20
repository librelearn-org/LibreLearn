import { useOutletContext } from "react-router";
import { useTranslation } from "react-i18next";
import { Logo } from "~/components/Logo";
import { useFlag } from "~/utils/useFlag";
import { FLAGS } from "~/utils/flags";
import { Text } from "@siemsiem/beerreact"

export default function Home() {
  const user = useOutletContext<any>();
  const { t } = useTranslation();
  const firstName = user?.name?.split(" ")[0] ?? "";
  const greeting =
    new Date().getHours() < 18
      ? t("startPage:greetingMorning", { name: firstName })
      : t("startPage:greetingEvening", { name: firstName });

  const testHoi = useFlag(FLAGS.HOI, false)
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

          <details style={{ marginTop: "1.5rem" }}>
            <summary>Meer info</summary>
            <p>{JSON.stringify(user)}</p>
          </details>

          {testHoi &&
            <Text as="h2">Hoi</Text>
          }

          {showMcp && (
            <>
              <Text as="h3">Nieuw: MCP</Text>
              <Text>Jij zit in de MCP testgroep! probeer het nu door https://Librelearn.nl/mcp toe te voegen aan je clanker</Text>
            </>)}
        </div>
      </div>
    </div>
  );
}
