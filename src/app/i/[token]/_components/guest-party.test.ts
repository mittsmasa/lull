import { describe, expect, it } from "vite-plus/test";
import {
  admitCount,
  answerSummary,
  partyLabel,
  partyMembers,
} from "./guest-party";

type Companion = {
  id: string;
  name: string;
  afterPartyAttending: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
};

function companion(name: string, overrides: Partial<Companion> = {}) {
  return {
    id: `c-${name}`,
    name,
    afterPartyAttending: false,
    checkedIn: false,
    checkedInAt: null,
    ...overrides,
  };
}

function party(
  overrides: {
    guestName?: string | null;
    afterPartyAttendance?: "attending" | "declined" | null;
    companions?: Companion[];
    checkedIn?: boolean;
    checkedInAt?: number | null;
  } = {},
) {
  return {
    guestName: "山田 太郎",
    afterPartyAttendance: null,
    companions: [],
    checkedIn: false,
    checkedInAt: null,
    ...overrides,
  };
}

describe("partyLabel", () => {
  it("同伴者がいなければ本人の名前だけ", () => {
    expect(partyLabel(party())).toBe("山田 太郎");
  });

  it("同伴者がいれば「ほか N 名」を付ける", () => {
    expect(
      partyLabel(
        party({ companions: [companion("山田 花子"), companion("山田 次郎")] }),
      ),
    ).toBe("山田 太郎 ほか 2 名");
  });

  it("名前の無い招待は「ご本人」と呼ぶ", () => {
    expect(partyLabel(party({ guestName: null }))).toBe("ご本人");
  });

  it("長い名前も切り詰めずにそのまま使う", () => {
    const long = "寿限無寿限無五劫の擦り切れ海砂利水魚の水行末雲来末風来末";
    expect(
      partyLabel(party({ guestName: long, companions: [companion("A")] })),
    ).toBe(`${long} ほか 1 名`);
  });
});

describe("answerSummary", () => {
  it("同伴者 0 名で懇親会なしなら本人の名前だけ", () => {
    expect(answerSummary(party())).toBe("山田 太郎");
  });

  it("懇親会に参加する人にだけ「（懇親会）」を付け、「・」で並べる", () => {
    expect(
      answerSummary(
        party({
          afterPartyAttendance: "attending",
          companions: [
            companion("山田 花子"),
            companion("山田 次郎", { afterPartyAttending: true }),
          ],
        }),
      ),
    ).toBe("山田 太郎（懇親会）・山田 花子・山田 次郎（懇親会）");
  });

  it("本人が懇親会を欠席なら本人には付けない", () => {
    expect(
      answerSummary(
        party({
          afterPartyAttendance: "declined",
          companions: [companion("山田 花子", { afterPartyAttending: true })],
        }),
      ),
    ).toBe("山田 太郎・山田 花子（懇親会）");
  });
});

describe("partyMembers", () => {
  it("本人を先頭に、同伴者を回答の順で並べる", () => {
    const members = partyMembers(
      party({ companions: [companion("山田 花子"), companion("山田 次郎")] }),
    );
    expect(members.map((m) => [m.name, m.isSelf])).toEqual([
      ["山田 太郎", true],
      ["山田 花子", false],
      ["山田 次郎", false],
    ]);
  });

  it("受付していない人の受付時刻は、記録が残っていても出さない", () => {
    const [self, other] = partyMembers(
      party({
        checkedIn: false,
        checkedInAt: 1000,
        companions: [
          companion("山田 花子", { checkedIn: true, checkedInAt: 2000 }),
        ],
      }),
    );
    expect(self).toMatchObject({ checkedIn: false, checkedInAt: null });
    expect(other).toMatchObject({ checkedIn: true, checkedInAt: 2000 });
  });

  it("懇親会の参加を人ごとに持つ", () => {
    const members = partyMembers(
      party({
        afterPartyAttendance: "attending",
        companions: [companion("山田 花子")],
      }),
    );
    expect(members.map((m) => m.afterParty)).toEqual([true, false]);
  });
});

describe("admitCount", () => {
  it("本人と同伴者の数", () => {
    expect(admitCount(party())).toBe(1);
    expect(admitCount(party({ companions: [companion("A")] }))).toBe(2);
  });
});
