import { Button, Card, Icon, Space } from "@siemsiem/beerreact";
import { useState } from "react";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { authClient } from "~/utils/auth/client";

const SCOPE_LABELS: Record<string, string> = {
  openid: "Je account-ID",
  profile: "Je naam en profielfoto",
  email: "Je e-mailadres",
  offline_access: "Ingelogd blijven via refresh token",
};

type PublicClientInfo = {
  client_name?: string;
  logo_uri?: string;
  client_uri?: string;
};

function safeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function safeHostname(raw?: string | null): string | null {
  const safe = safeHttpUrl(raw);
  return safe ? new URL(safe).hostname : null;
}

export async function clientLoader({ request }: { request: Request }) {
  const { data } = await authClient.getSession();
  const url = new URL(request.url);
  if (!data?.user) {
    return redirect(`/auth/login${url.search}`);
  }

  const clientId = url.searchParams.get("client_id");
  let client: PublicClientInfo | null = null;
  if (clientId) {
    try {
      const res = await authClient.oauth2.publicClient({
        query: { client_id: clientId },
      });
      if (res.data) client = res.data as PublicClientInfo;
    } catch {
      // Fallback op client_id
    }
  }

  return { user: data.user, client };
}

export default function OAuthConsent() {
  const { user, client } = useLoaderData<typeof clientLoader>();
  const [searchParams] = useSearchParams();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientId = searchParams.get("client_id") ?? "Onbekende applicatie";
  const clientName = client?.client_name?.trim() || clientId;
  const logoUrl = safeHttpUrl(client?.logo_uri);
  const clientHost = safeHostname(client?.client_uri);
  const scopeParam = searchParams.get("scope") ?? "openid profile email";
  const scopes = scopeParam.split(" ").filter(Boolean);

  const respond = async (accept: boolean) => {
    setError(null);
    setSubmitting(true);
    try {
      const oauthQuery = searchParams.toString();
      const { data, error: apiError } = await authClient.oauth2.consent({
        accept,
        ...(accept ? { scope: scopeParam } : {}),
        ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
      });
      if (apiError) {
        setError(apiError.message || "Toestemming verwerken mislukt.");
        return;
      }
      if (data?.url) {
        window.location.href = data.url;
      } else {
        setError("Geen redirect-URL ontvangen.");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Toestemming verwerken mislukt.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      className="middle-align center-align padding"
      style={{ minHeight: "100dvh", display: "flex" }}
    >
      <Card
        padding="large"
        style={{ width: "100%", maxWidth: "24rem", textAlign: "left" }}
      >
        <div
          className="row center-align middle-align"
          style={{ gap: "0.75rem", marginBottom: "1rem" }}
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={clientName}
              className="circle"
              style={{ width: "44px", height: "44px", objectFit: "cover" }}
            />
          ) : (
            <button
              type="button"
              className="circle large primary-container"
              aria-hidden="true"
              tabIndex={-1}
              style={{ pointerEvents: "none" }}
            >
              <Icon name="hub" />
            </button>
          )}
          <Icon name="sync_alt" />
          <img
            src="/logo.svg"
            alt="Librelearn"
            className="circle"
            style={{ width: "44px", height: "44px", objectFit: "contain" }}
          />
        </div>

        <div className="center-align">
          <h5 className="no-margin">{clientName}</h5>
          <p className="small-text no-margin" style={{ opacity: 0.75 }}>
            {clientHost ? `${clientHost} · ` : ""}
            {user.email}
          </p>
        </div>

        <Space size="small" />
        <ul className="list no-space">
          {scopes.map((scope) => (
            <li key={scope} style={{ paddingInline: 0 }}>
              <Icon name="check" />
              <span>{SCOPE_LABELS[scope] ?? scope}</span>
            </li>
          ))}
          <li style={{ paddingInline: 0 }}>
            <Icon name="check" />
            <span>Lijsten via MCP beheren</span>
          </li>
        </ul>

        {user.role === "admin" && (
          <p className="small-text error-text">
            Let op: je account heeft admin-rechten.
          </p>
        )}

        {error && (
          <p className="small-text error-text" role="alert">
            {error}
          </p>
        )}

        <Space size="small" />
        <nav className="right-align">
          <Button
            variant="transparent"
            disabled={submitting}
            onClick={() => respond(false)}
          >
            Weigeren
          </Button>
          <Button disabled={submitting} onClick={() => respond(true)}>
            Toestaan
          </Button>
        </nav>
      </Card>
    </main>
  );
}
