import {
  Badge,
  Box,
  Button,
  Input,
  Menu,
  MenuItem,
  Row,
  Select,
  Slider,
  Space,
  Switch,
  Text,
  useDialog,
} from "@siemsiem/beerreact";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { FLAG_IDS } from "~/utils/flags";
import { useTRPC } from "~/utils/trpc/react";

type FlagFormInput = {
  id: string;
  startDate?: Date;
  endDate: Date | null;
  sluitNaarWaneerKlaar: boolean | null;
  defaultValue: boolean;
  flipChance: number;
};

export function getFlagStatus(flag: {
  startDate: Date | string;
  endDate: Date | string | null;
  closed: boolean;
  closedTo: boolean | null;
  sluitNaarWaneerKlaar?: boolean | null;
}) {
  if (flag.closed) return `Gesloten (${flag.closedTo ? "aan" : "uit"})`;
  const now = new Date();
  if (now < new Date(flag.startDate)) return "Gepland";
  if (flag.endDate && now > new Date(flag.endDate)) {
    return flag.sluitNaarWaneerKlaar == null
      ? "Verlopen"
      : `Verlopen (${flag.sluitNaarWaneerKlaar ? "aan" : "uit"})`;
  }
  return "Actief";
}

export type FlagFormInitial = {
  id: string;
  startDate: Date | string;
  endDate: Date | string | null;
  sluitNaarWaneerKlaar: boolean | null;
  defaultValue: boolean;
  flipChance: number;
};

function toDatetimeLocal(value: Date | string | null | undefined) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function FlagDialog({
  initial,
  onSubmit,
  onCancel,
}: {
  initial?: FlagFormInitial;
  onSubmit: (input: FlagFormInput) => Promise<void>;
  onCancel: () => void;
}) {
  const isEdit = Boolean(initial);
  const [flagId, setFlagId] = useState(initial?.id ?? "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [startDate, setStartDate] = useState(
    toDatetimeLocal(initial?.startDate),
  );
  const [endDate, setEndDate] = useState(toDatetimeLocal(initial?.endDate));
  const [sluitNaarWaneerKlaar, setSluitNaarWaneerKlaar] = useState<string>(
    initial?.sluitNaarWaneerKlaar == null
      ? ""
      : String(initial.sluitNaarWaneerKlaar),
  );
  const [defaultValue, setDefaultValue] = useState(
    initial?.defaultValue ?? false,
  );
  const [flipChance, setFlipChance] = useState(initial?.flipChance ?? 0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = flagId.trim().toLowerCase();
  const filtered = FLAG_IDS.filter((id) => id.toLowerCase().includes(query));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        id: flagId.trim(),
        startDate: startDate ? new Date(startDate) : undefined,
        endDate: endDate ? new Date(endDate) : null,
        sluitNaarWaneerKlaar:
          sluitNaarWaneerKlaar === "" ? null : sluitNaarWaneerKlaar === "true",
        defaultValue,
        flipChance,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEdit
            ? "Opslaan mislukt"
            : "Aanmaken mislukt",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box as="form" direction="column" space="small" onSubmit={handleSubmit} height="medium">
      <Text variant="h6">{isEdit ? "Flag bewerken" : "New flag"}</Text>
      <Menu
        open={!isEdit && menuOpen && filtered.length > 0}
        onClose={() => setMenuOpen(false)}
        anchor={
          <Input
            label="Flag ID"
            value={flagId}
            required
            disabled={isEdit}
            onFocus={() => setMenuOpen(true)}
            onChange={(e) => {
              setFlagId(e.currentTarget.value);
              setMenuOpen(true);
            }}
          />
        }
      >
        {filtered.map((id) => (
          <MenuItem key={id} onClick={() => setFlagId(id)}>
            {id}
          </MenuItem>
        ))}
      </Menu>

      <Input
        type="datetime-local"
        label="Startdatum (optioneel)"
        value={startDate}
        onChange={(e) => setStartDate(e.currentTarget.value)}
      />
      <Input
        type="datetime-local"
        label="Einddatum (optioneel)"
        value={endDate}
        onChange={(e) => setEndDate(e.currentTarget.value)}
      />

      <Select
        label="Sluit naar wanneer klaar (na einddatum)"
        value={sluitNaarWaneerKlaar}
        onChange={(e) => setSluitNaarWaneerKlaar(e.currentTarget.value)}
      >
        <option value="">Standaardwaarde</option>
        <option value="true">Aan</option>
        <option value="false">Uit</option>
      </Select>

      <Row space="small" align="middle">
        <Text className="max">Standaardwaarde: {defaultValue ? "aan" : "uit"}</Text>
        <Switch
          checked={defaultValue}
          onChange={(e) => setDefaultValue(e.currentTarget.checked)}
        />
      </Row>

      <Box direction="column">
        <Text size="small">Flip kans: {flipChance}%</Text>
        <Slider
          min={0}
          max={100}
          step={1}
          value={flipChance}
          onChange={(value) => setFlipChance(value)}
        />
      </Box>

      {error && <Text color="error" size="small">{error}</Text>}

      <Space size="small" />
      <Row align="right" space="small">
        <Button type="button" variant="transparent" onClick={onCancel}>
          Annuleren
        </Button>
        <Button type="submit" icon="save" disabled={submitting}>
          {isEdit ? "Opslaan" : "Aanmaken"}
        </Button>
      </Row>
    </Box>
  );
}

export default function AdminFlags() {
  const trpc = useTRPC()
  const navigate = useNavigate()
  const flags = useQuery(trpc.flags.list.queryOptions())
  const dialog = useDialog()
  const createFlag = useMutation(
    trpc.flags.create.mutationOptions({
      onSuccess: () => {
        flags.refetch();
        dialog.closeDialog();
      },
    }),
  );

  const openFlagDialog = () => {
    dialog.pushDialog({
      content: (
        <FlagDialog
          onSubmit={async (input) => {
            await createFlag.mutateAsync(input);
          }}
          onCancel={() => dialog.closeDialog()}
        />
      ),
    });
  }
  return (
    <div className="padding">
      <div className="row middle-align">
        <h2 className="max no-margin">Flags</h2>
        <nav>
          <Button onClick={openFlagDialog} icon="add">
            New
          </Button>
          <Button variant="transparent" onClick={() => flags.refetch()}>
            Refresh
          </Button>
        </nav>
      </div>
      <Space size="small" />
      <ul className="list border">
        {flags.data?.map((flag) => (
          <li
            key={flag.id}
            onClick={() => navigate(`/admin/flags/${encodeURIComponent(flag.id)}`)}
            style={{ cursor: "pointer" }}
          >
            <div className="max">
              <div className="bold">{flag.id}</div>
              <div className="small-text">
                Standaard: {flag.defaultValue ? "aan" : "uit"} · Flip:{" "}
                {flag.flipChance}% · {flag.trueCount} aan / {flag.falseCount} uit
              </div>
            </div>
            <Badge inline background={flag.closed ? "error" : "primary"}>
              {getFlagStatus(flag)}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
