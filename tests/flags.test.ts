import { describe, expect, it } from "bun:test";
import {
  FLAG_ID_REGEX,
  getFlagBucket,
  resolveFlagValue,
  rollFlagValue,
} from "~/utils/flags.server";

const baseFlag = {
  id: "26.12.20.feat.test-flag",
  startDate: new Date("2026-12-01T00:00:00Z"),
  endDate: new Date("2026-12-31T00:00:00Z"),
  closed: false,
  closedTo: null,
  sluitNaarWaneerKlaar: null,
  defaultValue: false,
  flipChance: 50,
};

const inRange = new Date("2026-12-15T00:00:00Z");

describe("flags.server", () => {
  it("validates flag ID format", () => {
    expect(FLAG_ID_REGEX.test("26.12.20.feat.test-flag")).toBe(true);
    expect(FLAG_ID_REGEX.test("26.08.02.AB.klas-or-group")).toBe(true);
    expect(FLAG_ID_REGEX.test("26.09.05.fix.auth-bug")).toBe(true);
    expect(FLAG_ID_REGEX.test("27.04.01.event.1aprilgrap")).toBe(true);
    expect(FLAG_ID_REGEX.test("bad-id")).toBe(false);
    expect(FLAG_ID_REGEX.test("26.09.05.other.name")).toBe(false);
  });

  it("gives closed + closedTo highest priority over dates and assignments", () => {
    expect(
      resolveFlagValue(
        { ...baseFlag, closed: true, closedTo: true },
        false,
        new Date("2025-01-01T00:00:00Z"),
      ),
    ).toBe(true);
    expect(
      resolveFlagValue(
        { ...baseFlag, closed: true, closedTo: null, defaultValue: true },
        false,
        inRange,
      ),
    ).toBe(true);
  });

  it("returns defaultValue before startDate and sluitNaarWaneerKlaar after endDate", () => {
    expect(
      resolveFlagValue(baseFlag, true, new Date("2026-11-30T23:59:59Z")),
    ).toBe(false);
    expect(
      resolveFlagValue(baseFlag, true, new Date("2027-01-01T00:00:00Z")),
    ).toBe(false);
    expect(
      resolveFlagValue(
        { ...baseFlag, sluitNaarWaneerKlaar: true },
        false,
        new Date("2027-01-01T00:00:00Z"),
      ),
    ).toBe(true);
    expect(
      resolveFlagValue(
        { ...baseFlag, defaultValue: true, sluitNaarWaneerKlaar: false },
        true,
        new Date("2027-01-01T00:00:00Z"),
      ),
    ).toBe(false);
  });

  it("returns persisted assignment when active, else null for rollout", () => {
    expect(resolveFlagValue(baseFlag, true, inRange)).toBe(true);
    expect(resolveFlagValue(baseFlag, false, inRange)).toBe(false);
    expect(resolveFlagValue(baseFlag, undefined, inRange)).toBeNull();
  });

  it("computes deterministic 1-100 bucket and respects flipChance", () => {
    const b1 = getFlagBucket(baseFlag.id, "user-a");
    expect(b1).toBeGreaterThanOrEqual(1);
    expect(b1).toBeLessThanOrEqual(100);
    expect(getFlagBucket(baseFlag.id, "user-a")).toBe(b1);

    expect(rollFlagValue({ ...baseFlag, flipChance: 0 }, "user-a")).toBe(false);
    expect(rollFlagValue({ ...baseFlag, flipChance: 100 }, "user-a")).toBe(
      true,
    );
    expect(rollFlagValue(baseFlag, "user-a")).toBe(b1 <= baseFlag.flipChance);
    expect(
      rollFlagValue({ ...baseFlag, defaultValue: true, flipChance: 100 }, "user-a"),
    ).toBe(false);
  });
});
