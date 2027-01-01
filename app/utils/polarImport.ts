import { getSubjectBySlug, TaalSlugEnum } from "~/components/Icons";

export type ImportedPolarList = {
  name: string;
  language: TaalSlugEnum;
  fromLanguage: TaalSlugEnum;
  toLanguage: TaalSlugEnum;
  items: Array<{ vraag: string; antwoord: string }>;
};

const SUBJECT_MAP: Record<string, TaalSlugEnum> = {
  dutch: TaalSlugEnum.NL,
  nederlands: TaalSlugEnum.NL,
  nl: TaalSlugEnum.NL,
  english: TaalSlugEnum.EN,
  engels: TaalSlugEnum.EN,
  en: TaalSlugEnum.EN,
  french: TaalSlugEnum.FR,
  frans: TaalSlugEnum.FR,
  fr: TaalSlugEnum.FR,
  german: TaalSlugEnum.DE,
  duits: TaalSlugEnum.DE,
  de: TaalSlugEnum.DE,
  latin: TaalSlugEnum.LA,
  latijn: TaalSlugEnum.LA,
  la: TaalSlugEnum.LA,
  greek: TaalSlugEnum.GR,
  grieks: TaalSlugEnum.GR,
  gr: TaalSlugEnum.GR,
  spanish: TaalSlugEnum.SP,
  spaans: TaalSlugEnum.SP,
  sp: TaalSlugEnum.SP,
  es: TaalSlugEnum.SP,
};

function mapSubject(value: unknown, fallback = TaalSlugEnum.NL): TaalSlugEnum {
  if (typeof value !== "string") return fallback;
  return SUBJECT_MAP[value.trim().toLowerCase()] ?? fallback;
}

function getRawLists(data: any): unknown[] | null {
  if (Array.isArray(data?.user?.lists)) return data.user.lists;
  if (Array.isArray(data?.list_data?.created_lists)) {
    return data.list_data.created_lists;
  }
  if (Array.isArray(data?.data?.list_data?.created_lists)) {
    return data.data.list_data.created_lists;
  }
  if (Array.isArray(data?.lists)) return data.lists;
  return null;
}

export function parsePolarExport(jsonText: string): {
  lists: ImportedPolarList[];
  skippedLists: number;
} {
  const data = JSON.parse(jsonText);
  const rawLists = getRawLists(data);

  if (!rawLists) {
    throw new Error("Geen PolarLearn-export gevonden");
  }

  const lists: ImportedPolarList[] = [];
  let skippedLists = 0;

  for (const raw of rawLists) {
    if (!raw || typeof raw !== "object") {
      skippedLists++;
      continue;
    }

    const r = raw as Record<string, unknown>;
    const rawItems = Array.isArray(r.items)
      ? r.items
      : Array.isArray(r.data)
        ? r.data
        : null;

    if (!rawItems) {
      skippedLists++;
      continue;
    }

    const items: Array<{ vraag: string; antwoord: string }> = [];
    for (const item of rawItems) {
      const rawQ = item?.question ?? item?.["1"];
      const rawA = item?.answer ?? item?.["2"];
      const vraag = typeof rawQ === "string" ? rawQ.trim().slice(0, 100) : "";
      const antwoord =
        typeof rawA === "string" ? rawA.trim().slice(0, 100) : "";
      if (vraag && antwoord) items.push({ vraag, antwoord });
    }

    if (items.length === 0) {
      skippedLists++;
      continue;
    }

    const slug = mapSubject(r.subject);
    const subject = getSubjectBySlug(slug);
    const name =
      typeof r.name === "string" && r.name.trim()
        ? r.name.trim().slice(0, 100)
        : "Naamloze lijst";

    lists.push({
      name,
      language: slug,
      fromLanguage: mapSubject(
        r.lang_from,
        subject?.taalData.van ?? TaalSlugEnum.NL,
      ),
      toLanguage: mapSubject(
        r.lang_to,
        subject?.taalData.naar ?? TaalSlugEnum.NL,
      ),
      items,
    });
  }

  return { lists, skippedLists };
}
