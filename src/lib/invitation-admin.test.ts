import { describe, expect, it } from "vitest";
import {
  type AdminInvitationInput,
  attendanceOf,
  countInvitationFilters,
  filterInvitations,
  formatEventWideSummary,
  invitationMoney,
  invitationName,
  invitationQueryString,
  issuerOptions,
  parseInvitationQuery,
  REMOVED_ISSUER,
} from "./invitation-admin";

const fees = {
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 3000,
};

let seq = 0;
function inv(
  overrides: Partial<AdminInvitationInput> = {},
): AdminInvitationInput {
  seq += 1;
  return {
    id: `i${seq}`,
    guestName: null,
    guestEmail: null,
    status: "pending",
    invalidatedAt: null,
    respondedAt: null,
    memberId: "m1",
    inviterDisplayName: "佐藤 花子",
    companionCount: 0,
    companionNames: [],
    afterPartyAttendance: null,
    afterPartyCompanionCount: 0,
    paidAt: null,
    paidMethod: null,
    paidAmount: null,
    createdAt: seq,
    ...overrides,
  };
}

describe("attendanceOf", () => {
  it("無効化は status より先に「無効」", () => {
    expect(attendanceOf({ status: "declined", invalidatedAt: 1 })).toBe(
      "invalid",
    );
    expect(attendanceOf({ status: "accepted", invalidatedAt: null })).toBe(
      "accepted",
    );
  });
});

describe("invitationName", () => {
  it("回答前の宛名には「宛名」の印、宛名が無ければ（宛名なし）", () => {
    expect(
      invitationName({
        guestName: "おばあちゃん",
        respondedAt: null,
        status: "pending",
        companionCount: 0,
      }),
    ).toEqual({ name: "おばあちゃん", isAddressLabel: true, companions: null });
    expect(
      invitationName({
        guestName: null,
        respondedAt: null,
        status: "pending",
        companionCount: 0,
      }).name,
    ).toBe("（宛名なし）");
  });

  it("出席の同伴者は「ほか n 名」", () => {
    expect(
      invitationName({
        guestName: "山田 太郎",
        respondedAt: 1,
        status: "accepted",
        companionCount: 2,
      }),
    ).toEqual({
      name: "山田 太郎",
      isAddressLabel: false,
      companions: "ほか 2 名",
    });
  });
});

describe("invitationMoney", () => {
  it("出席で一部受領なら未払いと残額", () => {
    const money = invitationMoney(
      inv({
        status: "accepted",
        companionCount: 2,
        afterPartyAttendance: "attending",
        paidAt: 1,
        paidMethod: "stripe",
        paidAmount: 3000,
      }),
      fees,
    );
    expect(money).toEqual({
      billingTotal: 6000,
      paidAmount: 3000,
      mark: "unpaid",
      due: 3000,
    });
  });

  it("欠席で受領が残れば返金待ち", () => {
    expect(
      invitationMoney(
        inv({ status: "declined", paidAt: 1, paidAmount: 1000 }),
        fees,
      ).mark,
    ).toBe("refund");
  });

  it("全額受領なら支払い済み、無料なら印なし", () => {
    expect(
      invitationMoney(
        inv({ status: "accepted", paidAt: 1, paidAmount: 1000 }),
        fees,
      ).mark,
    ).toBe("paid");
    expect(
      invitationMoney(inv({ status: "accepted" }), {
        attendanceFee: 0,
        afterPartyEnabled: false,
        afterPartyFee: 0,
      }).mark,
    ).toBeNull();
  });
});

describe("parseInvitationQuery / invitationQueryString", () => {
  it("知らない絞り込みは「すべて」に倒し、往復で既定は省く", () => {
    const query = parseInvitationQuery({ filter: "bogus", q: "  山田 " });
    expect(query).toEqual({ filter: "all", issuer: null, q: "山田" });
    expect(invitationQueryString(query)).toBe("q=%E5%B1%B1%E7%94%B0");
  });

  it("ホームのリンク（?filter=refund）を読める", () => {
    expect(parseInvitationQuery({ filter: "refund" }).filter).toBe("refund");
    expect(
      invitationQueryString({ filter: "unpaid", issuer: "m2", q: "" }),
    ).toBe("filter=unpaid&issuer=m2");
  });
});

describe("filterInvitations / countInvitationFilters", () => {
  const rows = [
    inv({ guestName: "山田 太郎", status: "accepted", respondedAt: 1 }),
    inv({
      guestName: "鈴木 恵",
      status: "declined",
      paidAt: 1,
      paidAmount: 1000,
    }),
    inv({
      guestName: "おばあちゃん",
      memberId: "m2",
      inviterDisplayName: "高橋 健",
    }),
    inv({ guestName: "元同僚", invalidatedAt: 1, memberId: null }),
    inv({
      guestName: "井上 誠",
      status: "accepted",
      companionNames: ["井上 ゆか"],
      companionCount: 1,
      paidAt: 1,
      paidAmount: 2000,
    }),
  ];

  it("段階の絞り込み・発行者・名前検索を重ね、新しい順に並べる", () => {
    const names = (q: Parameters<typeof filterInvitations>[1]) =>
      filterInvitations(rows, q, fees).map((r) => r.guestName);
    expect(names({ filter: "all", issuer: null, q: "" })).toEqual([
      "井上 誠",
      "元同僚",
      "おばあちゃん",
      "鈴木 恵",
      "山田 太郎",
    ]);
    expect(names({ filter: "unpaid", issuer: null, q: "" })).toEqual([
      "山田 太郎",
    ]);
    expect(names({ filter: "refund", issuer: null, q: "" })).toEqual([
      "鈴木 恵",
    ]);
    expect(names({ filter: "all", issuer: "m2", q: "" })).toEqual([
      "おばあちゃん",
    ]);
    expect(names({ filter: "all", issuer: REMOVED_ISSUER, q: "" })).toEqual([
      "元同僚",
    ]);
    // 同伴者の名前、全角半角と空白の違いでも見つかる
    expect(names({ filter: "all", issuer: null, q: "いのうえゆか" })).toEqual(
      [],
    );
    expect(names({ filter: "all", issuer: null, q: "井上ゆか" })).toEqual([
      "井上 誠",
    ]);
  });

  it("チップの件数は発行者の絞り込みだけを効かせる", () => {
    expect(countInvitationFilters(rows, null, fees)).toEqual({
      all: 5,
      pending: 1,
      accepted: 2,
      declined: 1,
      unpaid: 1,
      refund: 1,
    });
    expect(countInvitationFilters(rows, "m2", fees).all).toBe(1);
  });

  it("発行者の選択肢は発行の多い順、削除済みは最後に 1 つ", () => {
    expect(issuerOptions(rows)).toEqual([
      { key: "m1", label: "佐藤 花子", count: 3 },
      { key: "m2", label: "高橋 健", count: 1 },
      { key: REMOVED_ISSUER, label: "削除済みのメンバー", count: 1 },
    ]);
  });
});

describe("formatEventWideSummary", () => {
  it("座席があれば残りまで、無制限ならその旨", () => {
    expect(
      formatEventWideSummary({
        attendees: 28,
        totalSeats: 40,
        pendingGroups: 4,
        declinedGroups: 2,
      }),
    ).toBe("出席 28 名 / 40 席（残り 12 席）・未回答 4 組・欠席 2 組");
    expect(
      formatEventWideSummary({
        attendees: 3,
        totalSeats: 0,
        pendingGroups: 0,
        declinedGroups: 0,
      }),
    ).toBe("出席 3 名（座席は無制限）・未回答 0 組・欠席 0 組");
  });
});
