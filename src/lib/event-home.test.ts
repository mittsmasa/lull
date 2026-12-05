import { describe, expect, it } from "vite-plus/test";
import {
  type DraftChecklistInput,
  type NextActionInput,
  selectDraftChecklist,
  selectEventCardFigure,
  selectNextAction,
  selectRecentReplies,
} from "./event-home";

const stats: NextActionInput["stats"] = {
  programCount: 6,
  untimedProgramCount: 2,
  invitationPending: 4,
  expectedAttendees: 28,
  totalAttendees: 26,
  money: { refundPendingCount: 1, unpaidCount: 0 },
};

describe("selectNextAction", () => {
  it.each([
    ["draft", "プログラムを仕上げる", "/events/e1/program", "プログラムへ"],
    [
      "published",
      "ゲストに招待状を届ける",
      // 招待の一覧で発行シートを開いた状態
      "/events/e1/invitations?new=1",
      "招待を作る",
    ],
    ["ongoing", "来場者を受け付ける", "/events/e1/reception", "受付を開く"],
  ] as const)("%s は「%s」で %s へ", (status, title, href, label) => {
    const next = selectNextAction({ eventId: "e1", status, stats });
    expect(next).toMatchObject({
      heading: "次にやること",
      title,
      link: { href, label, tone: "primary" },
    });
  });

  it("下書きの補足に演目数と時刻未定の数を出す", () => {
    expect(
      selectNextAction({ eventId: "e1", status: "draft", stats }).detail,
    ).toBe("演目は 6 件。予定時刻が未定のものが 2 件あります。");
    expect(
      selectNextAction({
        eventId: "e1",
        status: "draft",
        stats: { ...stats, programCount: 0, untimedProgramCount: 0 },
      }).detail,
    ).toBe("演目はまだありません。プログラムから追加してください。");
  });

  it("公開中は未回答が無ければ補足を出さない", () => {
    expect(
      selectNextAction({
        eventId: "e1",
        status: "published",
        stats: { ...stats, invitationPending: 0 },
      }).detail,
    ).toBeUndefined();
  });

  it("終了: 来場漏れと返金待ちを並べ、返金待ちがあれば招待の絞り込みへ", () => {
    expect(
      selectNextAction({ eventId: "e1", status: "finished", stats }),
    ).toMatchObject({
      heading: "残っていること",
      title: "来場漏れ 2 名・返金待ち 1 組",
      link: {
        href: "/events/e1/invitations?filter=refund",
        label: "招待で確認する",
        tone: "secondary",
      },
    });
  });

  it("終了: 未払いが残れば並べ、返金待ちが無ければ未払いの絞り込みへ", () => {
    expect(
      selectNextAction({
        eventId: "e1",
        status: "finished",
        stats: { ...stats, money: { refundPendingCount: 0, unpaidCount: 3 } },
      }),
    ).toMatchObject({
      title: "来場漏れ 2 名・未払い 3 組",
      link: { href: "/events/e1/invitations?filter=unpaid" },
    });
  });

  it("終了: 来場漏れだけなら受付の後追いへ", () => {
    expect(
      selectNextAction({
        eventId: "e1",
        status: "finished",
        stats: { ...stats, money: { refundPendingCount: 0, unpaidCount: 0 } },
      }),
    ).toMatchObject({
      title: "来場漏れ 2 名",
      link: { href: "/events/e1/reception", label: "来場を後から記録" },
    });
  });

  it("終了: 何も残っていなければ行き先を出さない", () => {
    const next = selectNextAction({
      eventId: "e1",
      status: "finished",
      stats: {
        ...stats,
        totalAttendees: 28,
        money: { refundPendingCount: 0, unpaidCount: 0 },
      },
    });
    expect(next.title).toBe("残っていることはありません");
    expect(next.link).toBeUndefined();
  });
});

describe("selectDraftChecklist", () => {
  const input: DraftChecklistInput = {
    eventId: "e1",
    event: {
      startDatetime: "2027-02-13T19:00",
      venue: "喫茶と酒 ふくろう",
      totalSeats: 40,
      attendanceFee: 1000,
      afterPartyEnabled: true,
      afterPartyFee: 3000,
      showProgram: true,
    },
    stats: {
      performerCount: 4,
      performerInvitationPendingCount: 1,
      programCount: 6,
      untimedProgramCount: 2,
    },
  };

  it("デザインの例（3 / 4）を組み立てる", () => {
    const items = selectDraftChecklist(input);
    expect(items.map((i) => [i.label, i.done])).toEqual([
      ["日時と会場", true],
      ["料金", true],
      ["出演者", true],
      ["プログラム", false],
    ]);
    expect(items[0].summary).toBe(
      "2027/2/13（土）19:00 ・ 喫茶と酒 ふくろう ・ 40 席",
    );
    expect(items[0].shortSummary).toBe("2/13 喫茶と酒 ふくろう");
    expect(items[1].summary).toBe("1,000 円 ・ 懇親会 3,000 円");
    expect(items[1].shortSummary).toBe("1,000 + 3,000");
    expect(items[2].summary).toBe("4 人参加 ・ 1 人招待中");
    expect(items[3]).toMatchObject({
      summary: "6 件 ・ 招待状に表示: オン",
      flag: "時刻未定 2",
      link: { href: "/events/e1/program" },
    });
  });

  it("料金が無ければ未完了にし、無料で公開されると知らせる", () => {
    const [, fees] = selectDraftChecklist({
      ...input,
      event: { ...input.event, attendanceFee: 0, afterPartyEnabled: false },
    });
    expect(fees).toMatchObject({
      done: false,
      summary: "未設定（無料で公開されます）",
      shortSummary: "無料",
    });
  });

  it("出演者もプログラムも無い・座席無制限", () => {
    const items = selectDraftChecklist({
      ...input,
      event: { ...input.event, totalSeats: null },
      stats: {
        performerCount: 0,
        performerInvitationPendingCount: 0,
        programCount: 0,
        untimedProgramCount: 0,
      },
    });
    expect(items[0].summary).toContain("座席は無制限");
    expect(items[2]).toMatchObject({ done: false, summary: "まだいません" });
    expect(items[3]).toMatchObject({ done: false, summary: "まだありません" });
    expect(items[3].flag).toBeUndefined();
  });

  it("時刻がすべて決まっていればプログラムは済み", () => {
    const items = selectDraftChecklist({
      ...input,
      stats: { ...input.stats, untimedProgramCount: 0 },
    });
    expect(items[3].done).toBe(true);
  });
});

describe("selectEventCardFigure", () => {
  const card = {
    totalSeats: 40,
    programCount: 4,
    attendeeCount: 28,
    checkedInCount: 18,
  };

  it("下書きは演目数", () => {
    expect(selectEventCardFigure({ ...card, status: "draft" })).toEqual({
      label: "プログラム",
      value: "4",
      unit: "件",
    });
  });

  it("公開中は出席と座席とメーター、無制限ならメーターなし", () => {
    expect(
      selectEventCardFigure({ ...card, status: "published" }),
    ).toMatchObject({
      label: "出席",
      value: "28 / 40",
      unit: "席",
      meter: { value: 28, max: 40 },
    });
    expect(
      selectEventCardFigure({ ...card, status: "published", totalSeats: null }),
    ).toEqual({ label: "出席", value: "28", unit: "名" });
  });

  it("開催中は来場の進み具合、終了は数字だけ", () => {
    expect(selectEventCardFigure({ ...card, status: "ongoing" })).toMatchObject(
      { label: "来場", value: "18 / 28", meter: { max: 28 } },
    );
    expect(
      selectEventCardFigure({ ...card, status: "finished" }).meter,
    ).toBeUndefined();
  });
});

describe("selectRecentReplies", () => {
  type Inv = Parameters<typeof selectRecentReplies>[0][number];
  const inv = (id: string, overrides: Partial<Inv> = {}): Inv => ({
    id,
    guestName: id,
    status: "accepted",
    invalidatedAt: null,
    respondedAt: 100,
    memberId: "m-organizer",
    companionCount: 0,
    afterPartyAttendance: null,
    afterPartyCompanionCount: 0,
    inviterDisplayName: "主催",
    ...overrides,
  });
  const organizer = { id: "m-organizer", role: "organizer" as const };
  const performer = { id: "m-performer", role: "performer" as const };
  const opts = { limit: 5, afterPartyEnabled: true };

  it("出演者は自分が発行した招待の回答だけを見る", () => {
    const replies = selectRecentReplies(
      [
        inv("mine", { memberId: "m-performer" }),
        inv("others", { memberId: "m-other" }),
        inv("organizer's", { memberId: "m-organizer" }),
      ],
      performer,
      opts,
    );
    expect(replies.map((r) => r.id)).toEqual(["mine"]);
  });

  it("主催者はだれが発行した招待の回答も見る", () => {
    const replies = selectRecentReplies(
      [inv("a", { memberId: "m-performer" }), inv("b", { memberId: null })],
      organizer,
      opts,
    );
    expect(replies).toHaveLength(2);
  });

  it("未回答と無効化された招待を外し、回答の新しい順に limit 件", () => {
    const replies = selectRecentReplies(
      [
        inv("old", { respondedAt: 1 }),
        inv("pending", { status: "pending", respondedAt: null }),
        inv("invalidated", { invalidatedAt: 5, respondedAt: 9 }),
        inv("declined", { status: "declined", respondedAt: 3 }),
        inv("new", { respondedAt: 4 }),
      ],
      organizer,
      { ...opts, limit: 2 },
    );
    expect(replies.map((r) => r.id)).toEqual(["new", "declined"]);
  });

  it("懇親会の人数は懇親会が無効なら 0", () => {
    const answered = inv("a", {
      afterPartyAttendance: "attending",
      afterPartyCompanionCount: 1,
    });
    expect(
      selectRecentReplies([answered], organizer, opts)[0].afterPartyCount,
    ).toBe(2);
    expect(
      selectRecentReplies([answered], organizer, {
        ...opts,
        afterPartyEnabled: false,
      })[0].afterPartyCount,
    ).toBe(0);
  });
});
