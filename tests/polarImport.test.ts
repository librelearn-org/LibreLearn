import { describe, expect, it } from "bun:test";
import { TaalSlugEnum } from "~/components/Icons";
import { FLAGS, FLAG_DEFAULTS } from "~/utils/flags";
import { FLAG_ID_REGEX } from "~/utils/flags.server";
import { parsePolarExport } from "~/utils/polarImport";

describe("polarImport", () => {
  it("registers feat.polarImport flag with default true", () => {
    expect(FLAG_ID_REGEX.test(FLAGS.POLAR_IMPORT)).toBe(true);
    expect(FLAGS.POLAR_IMPORT.endsWith(".feat.polarImport")).toBe(true);
    expect(FLAG_DEFAULTS[FLAGS.POLAR_IMPORT]).toBe(true);
  });

  it("extracts non-empty lists and maps subjects", () => {
    const sample = JSON.stringify({
      user: {
        lists: [
          { name: "Leeg", subject: "other", items: [] },
          {
            name: "zer acuraten lijst",
            subject: "latin",
            items: [
              { question: "arbor", answer: "boom" },
              { question: "  ", answer: "skip" },
            ],
          },
          {
            name: "Naamloze lijst",
            subject: "other",
            items: [{ question: "test", answer: "{a,b,c}" }],
          },
        ],
      },
    });

    const { lists, skippedLists } = parsePolarExport(sample);
    expect(skippedLists).toBe(1);
    expect(lists).toEqual([
      {
        name: "zer acuraten lijst",
        language: TaalSlugEnum.LA,
        fromLanguage: TaalSlugEnum.LA,
        toLanguage: TaalSlugEnum.NL,
        items: [{ vraag: "arbor", antwoord: "boom" }],
      },
      {
        name: "Naamloze lijst",
        language: TaalSlugEnum.NL,
        fromLanguage: TaalSlugEnum.NL,
        toLanguage: TaalSlugEnum.NL,
        items: [{ vraag: "test", antwoord: "{a,b,c}" }],
      },
    ]);
  });

  it("extracts lists from PolarLearn v1 export (list_data.created_lists)", () => {
    const v1Sample = JSON.stringify({
      id: "user-1",
      list_data: {
        created_lists: [
          {
            list_id: "1",
            name: "Spaans H1",
            mode: "list",
            subject: "ES",
            lang_from: "ES",
            lang_to: "NL",
            data: [
              { "1": "hola", "2": "hallo" },
              { "1": "", "2": "leeg" },
            ],
          },
          {
            list_id: "2",
            name: "Samenvatting bio",
            mode: "summary",
            subject: "BI",
            data: null,
            summaryContent: "# Bio",
          },
        ],
      },
    });

    const { lists, skippedLists } = parsePolarExport(v1Sample);
    expect(skippedLists).toBe(1);
    expect(lists).toEqual([
      {
        name: "Spaans H1",
        language: TaalSlugEnum.SP,
        fromLanguage: TaalSlugEnum.SP,
        toLanguage: TaalSlugEnum.NL,
        items: [{ vraag: "hola", antwoord: "hallo" }],
      },
    ]);
  });

  it("throws on invalid export json", () => {
    expect(() => parsePolarExport("{}")).toThrow();
    expect(() => parsePolarExport("not json")).toThrow();
  });
});
