import {
  Badge,
  Button,
  Card,
  Input,
  Menu,
  MenuItem,
  Space,
  Text,
  useDialog,
} from "@siemsiem/beerreact";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { FlagDialog, getFlagStatus } from "~/routes/admin/flags";
import { useTRPC } from "~/utils/trpc/react";

function formatDate(value: Date | string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("nl-NL");
}

export default function AdminFlagDetail() {
  const { flagId = "" } = useParams();
  const navigate = useNavigate();
  const trpc = useTRPC();
  const dialog = useDialog();
  const [userId, setUserId] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const flagQuery = useQuery(trpc.flags.getById.queryOptions(flagId));
  const flag = flagQuery.data;
  const usersQuery = useQuery(
    trpc.admin.getAllUsers.queryOptions(
      { limit: 10, search: userId.trim() || undefined },
      { enabled: userMenuOpen },
    ),
  );
  const userSuggestions = usersQuery.data?.users ?? [];

  const updateFlag = useMutation(
    trpc.flags.update.mutationOptions({
      onSuccess: () => {
        flagQuery.refetch();
        dialog.closeDialog();
      },
    }),
  );
  const closeFlag = useMutation(
    trpc.flags.close.mutationOptions({
      onSuccess: () => flagQuery.refetch(),
    }),
  );
  const reopenFlag = useMutation(
    trpc.flags.reopen.mutationOptions({
      onSuccess: () => flagQuery.refetch(),
    }),
  );
  const recalcFlag = useMutation(
    trpc.flags.recalculate.mutationOptions({
      onSuccess: () => flagQuery.refetch(),
    }),
  );
  const deleteFlag = useMutation(
    trpc.flags.delete.mutationOptions({
      onSuccess: () => navigate("/admin/flags"),
    }),
  );
  const setUserFlag = useMutation(
    trpc.flags.setUserFlag.mutationOptions({
      onSuccess: () => {
        setUserId("");
        setOverrideError(null);
        flagQuery.refetch();
      },
      onError: (err) => setOverrideError(err.message),
    }),
  );

  if (flagQuery.isLoading) {
    return (
      <div className="padding">
        <p>Laden...</p>
      </div>
    );
  }

  if (flagQuery.isError || !flag) {
    return (
      <div className="padding">
        <Button
          variant="transparent"
          icon="arrow_back"
          onClick={() => navigate("/admin/flags")}
        >
          Terug naar flags
        </Button>
        <p className="error-text">Flag niet gevonden.</p>
      </div>
    );
  }

  const openEditDialog = () => {
    dialog.pushDialog({
      content: (
        <FlagDialog
          initial={flag}
          onSubmit={async (input) => {
            await updateFlag.mutateAsync(input);
          }}
          onCancel={() => dialog.closeDialog()}
        />
      ),
    });
  };

  const handleDelete = () => {
    if (!window.confirm(`Flag "${flag.id}" definitief verwijderen?`)) return;
    deleteFlag.mutate({ id: flag.id });
  };

  return (
    <div className="padding">
      <div className="row middle-align">
        <Button
          variant="transparent"
          icon="arrow_back"
          onClick={() => navigate("/admin/flags")}
        />
        <h4 className="max no-margin" style={{ wordBreak: "break-word" }}>
          {flag.id}
        </h4>
        <Badge inline background={flag.closed ? "error" : "primary"}>
          {getFlagStatus(flag)}
        </Badge>
      </div>

      <Space size="medium" />

      <Card padding="medium">
        <div className="grid">
          <div className="s6 m4 l3">
            <div className="small-text" style={{ opacity: 0.7 }}>Startdatum</div>
            <div>{formatDate(flag.startDate)}</div>
          </div>
          <div className="s6 m4 l3">
            <div className="small-text" style={{ opacity: 0.7 }}>Einddatum</div>
            <div>{formatDate(flag.endDate)}</div>
          </div>
          <div className="s6 m4 l2">
            <div className="small-text" style={{ opacity: 0.7 }}>Standaard</div>
            <div>{flag.defaultValue ? "aan" : "uit"}</div>
          </div>
          <div className="s6 m4 l2">
            <div className="small-text" style={{ opacity: 0.7 }}>Flip kans</div>
            <div>{flag.flipChance}%</div>
          </div>
          <div className="s6 m4 l2">
            <div className="small-text" style={{ opacity: 0.7 }}>Eindwaarde</div>
            <div>
              {flag.sluitNaarWaneerKlaar == null
                ? "standaard"
                : flag.sluitNaarWaneerKlaar
                  ? "aan"
                  : "uit"}
            </div>
          </div>
          <div className="s6 m4 l2">
            <div className="small-text" style={{ opacity: 0.7 }}>Verdeling</div>
            <div>
              {flag.trueCount} aan / {flag.falseCount} uit
            </div>
          </div>
        </div>

        <Space size="medium" />
        <nav className="wrap">
          <Button icon="edit" onClick={openEditDialog}>
            Bewerken
          </Button>
          <Button
            variant="transparent"
            icon="refresh"
            disabled={recalcFlag.isPending}
            onClick={() => {
              if (
                !window.confirm(
                  "Alle gebruikersstatussen voor deze flag opnieuw berekenen op basis van de huidige kansen?",
                )
              ) {
                return;
              }
              recalcFlag.mutate({ id: flag.id });
            }}
          >
            Herberekenen
          </Button>
          {flag.closed ? (
            <Button
              variant="transparent"
              icon="lock_open"
              disabled={reopenFlag.isPending}
              onClick={() => reopenFlag.mutate({ id: flag.id })}
            >
              Heropenen
            </Button>
          ) : (
            <>
              <Button
                variant="transparent"
                onClick={() => closeFlag.mutate({ id: flag.id, closedTo: true })}
              >
                Sluit naar aan
              </Button>
              <Button
                variant="transparent"
                onClick={() =>
                  closeFlag.mutate({ id: flag.id, closedTo: false })
                }
              >
                Sluit naar uit
              </Button>
            </>
          )}
          <Button
            variant="transparent"
            icon="delete"
            disabled={deleteFlag.isPending}
            onClick={handleDelete}
          >
            Verwijderen
          </Button>
        </nav>
      </Card>

      <Space size="medium" />

      <Card padding="medium">
        <Text variant="h6">Gebruikersstatussen ({flag.assignments.length})</Text>
        <Space size="small" />
        <div
          className="row left-align middle-align wrap"
          style={{ gap: "0.75rem" }}
        >
          <Menu
            open={userMenuOpen && userSuggestions.length > 0}
            onClose={() => setUserMenuOpen(false)}
            noWrap
            position="bottom"
            style={{ minWidth: "20rem", maxWidth: "100%" }}
            anchor={
              <Input
                type="search"
                name="flag-user-filter"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                data-form-type="other"
                label="Zoek gebruiker"
                value={userId}
                style={{ width: "20rem", maxWidth: "100%" }}
                onFocus={() => setUserMenuOpen(true)}
                onChange={(e) => {
                  setUserId(e.currentTarget.value);
                  setUserMenuOpen(true);
                }}
              />
            }
          >
            {userSuggestions.map((u) => (
              <MenuItem key={u.id} onClick={() => setUserId(u.id)}>
                {u.name ? `${u.name} (${u.email})` : u.email}
              </MenuItem>
            ))}
          </Menu>
          <Button
            disabled={!userId.trim() || setUserFlag.isPending}
            onClick={() =>
              setUserFlag.mutate({
                flagId: flag.id,
                userId: userId.trim(),
                value: true,
              })
            }
          >
            Aan
          </Button>
          <Button
            variant="transparent"
            disabled={!userId.trim() || setUserFlag.isPending}
            onClick={() =>
              setUserFlag.mutate({
                flagId: flag.id,
                userId: userId.trim(),
                value: false,
              })
            }
          >
            Uit
          </Button>
        </div>
        {overrideError && (
          <p className="error-text small-text">{overrideError}</p>
        )}

        <Space size="small" />
        {flag.assignments.length === 0 ? (
          <p className="small-text">Nog geen gebruikersstatussen.</p>
        ) : (
          <ul className="list border">
            {flag.assignments.map((a) => (
              <li key={a.userId}>
                <div className="max">
                  <div>{a.user.name || a.user.email}</div>
                  <div className="small-text">{a.userId}</div>
                </div>
                <Badge inline background={a.value ? "primary" : "secondary"}>
                  {a.value ? "aan" : "uit"}
                </Badge>
                <Button
                  variant="transparent"
                  icon="swap_horiz"
                  onClick={() =>
                    setUserFlag.mutate({
                      flagId: flag.id,
                      userId: a.userId,
                      value: !a.value,
                    })
                  }
                />
                <Button
                  variant="transparent"
                  icon="delete"
                  onClick={() =>
                    setUserFlag.mutate({
                      flagId: flag.id,
                      userId: a.userId,
                      value: null,
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
