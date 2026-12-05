import { describe, expect, it } from "vite-plus/test";
import type { PaidMethod } from "@/db/schema";
import type { ReceptionRosterItem } from "./queries/invitations";
import {
  alreadyCheckedInMessage,
  applyCheckIn,
  type CheckInTarget,
  checkedInMessage,
  checkInKey,
  checkInLabel,
  classifyCameraError,
  type DeviceCheckIn,
  extractInvitationToken,
  failScanGate,
  filterAttendees,
  flattenAttendees,
  groupTitle,
  initialUi,
  isCameraActive,
  networkErrorCopy,
  passScanGate,
  payErrorHint,
  type ReceptionUi,
  receptionRosterScope,
  reducePay,
  reduceUi,
  rosterBlockCode,
  searchRoster,
  selectDeviceCheckIns,
  selectGroup,
  selectMobileView,
  selectReceptionMode,
  upsertRosterItem,
} from "./reception";

const fees = {
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 3000,
};

function item(over: Partial<ReceptionRosterItem> = {}): ReceptionRosterItem {
  return {
    id: "inv-1",
    guestName: "山田 太郎",
    inviterDisplayName: "佐藤 花子",
    status: "accepted",
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAmount: 0,
    receipts: [],
    companions: [],
    ...over,
  };
}

/** 受領 1 回分（取消されていない）を持つ招待の受領 */
const received = (amount: number, method: PaidMethod = "stripe") => ({
  paidAmount: amount,
  receipts: [
    {
      id: `r-${amount}`,
      amount,
      method,
      receivedAt: 1,
      checkoutSessionId: null,
    },
  ],
});

const companion = (id: string, name: string, over = {}) => ({
  id,
  name,
  checkedIn: false,
  checkedInAt: null,
  afterPartyAttending: false,
  ...over,
});

describe("extractInvitationToken", () => {
  it("招待状の URL から token を取り出し、Lull の QR でなければ null", () => {
    expect(extractInvitationToken("https://lull.example/i/abc_D-1")).toBe(
      "abc_D-1",
    );
    expect(extractInvitationToken("https://example.com/x")).toBeNull();
  });
});

describe("passScanGate", () => {
  it("同じ QR を見続けている間は無視し、離れて 3 秒たてば通す", () => {
    const first = passScanGate(null, "t1", 0);
    expect(first.ignore).toBe(false);
    const held = passScanGate(first.gate, "t1", 2500);
    expect(held.ignore).toBe(true);
    // 見続けると時刻が延びるので、最初から 3 秒を超えても無視のまま
    expect(passScanGate(held.gate, "t1", 4000).ignore).toBe(true);
    expect(passScanGate(held.gate, "t1", 5600).ignore).toBe(false);
  });

  it("別の QR はすぐ通す", () => {
    const first = passScanGate(null, "t1", 0);
    expect(passScanGate(first.gate, "t2", 100).ignore).toBe(false);
  });

  it("照会に失敗した QR は、見せ続けても 3 秒たてば読み直す", () => {
    const failed = failScanGate("t1", 1000);
    const held = passScanGate(failed, "t1", 2000);
    expect(held.ignore).toBe(true);
    expect(passScanGate(held.gate, "t1", 3900).ignore).toBe(true);
    expect(passScanGate(held.gate, "t1", 4000).ignore).toBe(false);
  });

  it("照会に失敗したあとでも、別の QR はすぐ通す", () => {
    const failed = failScanGate("t1", 1000);
    expect(passScanGate(failed, "t2", 1100).ignore).toBe(false);
  });
});

describe("classifyCameraError", () => {
  it("権限拒否・カメラなし・非対応・その他を分ける", () => {
    expect(classifyCameraError(new DOMException("x", "NotAllowedError"))).toBe(
      "denied",
    );
    expect(
      classifyCameraError("NotFoundError: Requested device not found"),
    ).toBe("missing");
    expect(
      classifyCameraError("Camera streaming not supported by the browser."),
    ).toBe("unsupported");
    expect(classifyCameraError(new Error("boom"))).toBe("failed");
  });
});

describe("groupTitle / checkInLabel", () => {
  it("同伴者がいれば「ほか n 名」を付ける", () => {
    expect(groupTitle("山田 太郎", 2)).toBe("山田 太郎 ほか 2 名");
    expect(groupTitle(null, 0)).toBe("名前未登録");
    expect(checkInLabel(["山田 太郎", "山田 花子"])).toBe(
      "山田 太郎 ほか 1 名",
    );
    expect(checkInLabel(["佐藤 和子"])).toBe("佐藤 和子");
    expect(checkedInMessage(["山田 太郎"])).toBe(
      "山田 太郎さんの来場を記録しました",
    );
    expect(checkedInMessage(["山田 太郎", "山田 花子", "山田 陽太"])).toBe(
      "山田 太郎さんほか 2 名の来場を記録しました",
    );
  });
});

describe("rosterBlockCode", () => {
  it("無効化は欠席より先に見る", () => {
    expect(
      rosterBlockCode(item({ status: "declined", invalidated: true })),
    ).toBe("invalidated");
    expect(rosterBlockCode(item({ status: "declined" }))).toBe("declined");
    expect(rosterBlockCode(item({ status: "pending" }))).toBe("pending");
    expect(rosterBlockCode(item())).toBeNull();
  });
});

describe("selectGroup", () => {
  it("本人と同伴者を 1 行ずつにし、懇親会・残り人数・未払いを出す", () => {
    const g = selectGroup(
      item({
        afterPartyAttendance: "attending",
        checkedIn: true,
        checkedInAt: 10,
        companions: [
          companion("c1", "山田 花子", { afterPartyAttending: true }),
          companion("c2", "山田 陽太"),
        ],
      }),
      fees,
    );
    expect(g.title).toBe("山田 太郎 ほか 2 名");
    expect(g.persons.map((p) => [p.name, p.afterParty, p.checkedIn])).toEqual([
      ["山田 太郎", true, true],
      ["山田 花子", true, false],
      ["山田 陽太", false, false],
    ]);
    expect(g.remaining).toBe(2);
    // 参加費 1,000 × 3 + 懇親会 3,000 × 2
    expect(g.payment.due).toBe(9000);
    expect(g.payment.fullyPaid).toBe(false);
  });

  it("懇親会の無い会では懇親会を出さない", () => {
    const g = selectGroup(item({ afterPartyAttendance: "attending" }), {
      ...fees,
      afterPartyEnabled: false,
    });
    expect(g.persons[0].afterParty).toBeNull();
  });

  it("一部受領なら差額を due に、過受領は 0 にする", () => {
    expect(
      selectGroup(item({ ...received(400, "stripe") }), fees).payment.due,
    ).toBe(600);
    const over = selectGroup(
      item({ ...received(5000, "stripe") }),
      fees,
    ).payment;
    expect([over.due, over.fullyPaid]).toEqual([0, true]);
  });
});

describe("searchRoster", () => {
  const roster = [
    item({ id: "a", guestName: "山口 健一", status: "declined" }),
    item({
      id: "b",
      guestName: "井上 誠",
      companions: [companion("c1", "山本 結衣", { checkedIn: true })],
      checkedIn: true,
    }),
    item({
      id: "c",
      guestName: "山田 太郎",
      companions: [companion("c2", "山田 花子")],
    }),
    item({ id: "d", guestName: "鈴木 恵" }),
  ];

  it("本人名か同伴者名で引き、記録できる招待を先に、欠席は理由付きで後に出す", () => {
    const yama = searchRoster(roster, "山", fees);
    expect(yama.map((h) => [h.item.id, h.blockCode])).toEqual([
      ["b", null],
      ["c", null],
      ["a", "declined"],
    ]);
    expect(yama[0]).toMatchObject({ arrived: 2, total: 2, unpaid: true });
  });

  it("空白の違いを無視し、空の検索語は何も返さない", () => {
    expect(
      searchRoster(roster, "山田　太郎", fees).map((h) => h.item.id),
    ).toEqual(["c"]);
    expect(searchRoster(roster, "  ", fees)).toEqual([]);
  });

  it("欠席の招待は未払いにしない", () => {
    expect(searchRoster(roster, "山口", fees)[0].unpaid).toBe(false);
  });
});

describe("flattenAttendees / filterAttendees", () => {
  const roster = [
    item({
      id: "a",
      guestName: "佐藤 和子",
      checkedIn: true,
      checkedInAt: 5,
      companions: [companion("c1", "小松 亮")],
    }),
    item({ id: "b", guestName: "石川 奈央" }),
    item({ id: "x", guestName: "欠席 さん", status: "declined" }),
    item({ id: "y", guestName: "無効 さん", invalidated: true }),
  ];

  it("記録できる招待を 1 人 1 行にし、同伴者には本人の名前を添える", () => {
    const people = flattenAttendees(roster);
    expect(people.map((p) => [p.name, p.companionOf, p.checkedIn])).toEqual([
      ["佐藤 和子", null, true],
      ["小松 亮", "佐藤 和子", false],
      ["石川 奈央", null, false],
    ]);
  });

  it("検索語が空なら未来場だけ、あれば記録済みも含める", () => {
    const people = flattenAttendees(roster);
    expect(filterAttendees(people, "").map((p) => p.name)).toEqual([
      "小松 亮",
      "石川 奈央",
    ]);
    expect(filterAttendees(people, "佐藤").map((p) => p.name)).toEqual([
      "佐藤 和子",
    ]);
  });
});

describe("applyCheckIn / upsertRosterItem", () => {
  it("指定した人だけ記録・取り消しを反映する", () => {
    const roster = [
      item({ companions: [companion("c1", "A"), companion("c2", "B")] }),
      item({ id: "other" }),
    ];
    const recorded = applyCheckIn(
      roster,
      "inv-1",
      [{ type: "guest" }, { type: "companion", id: "c2" }],
      true,
      42,
    );
    expect(recorded[0]).toMatchObject({ checkedIn: true, checkedInAt: 42 });
    expect(recorded[0].companions.map((c) => c.checkedInAt)).toEqual([
      null,
      42,
    ]);
    expect(recorded[1]).toBe(roster[1]);
    const undone = applyCheckIn(
      recorded,
      "inv-1",
      [{ type: "guest" }],
      false,
      99,
    );
    expect(undone[0]).toMatchObject({ checkedIn: false, checkedInAt: null });
  });

  it("一覧に無い招待は末尾に足し、ある招待は置き換える", () => {
    const roster = [item()];
    expect(upsertRosterItem(roster, item({ id: "new" }))).toHaveLength(2);
    expect(
      upsertRosterItem(roster, item({ guestName: "変更後" }))[0].guestName,
    ).toBe("変更後");
  });
});

describe("画面の出し分け", () => {
  const live = { status: "ongoing" as const };
  const open = (ui: ReceptionUi, isDesktop: boolean) =>
    reduceUi(
      ui,
      { type: "openGroup", invitationId: "i", notice: null },
      {
        ...live,
        isDesktop,
      },
    );

  it("開催中はカメラ、終了後は後追いの一覧から始める", () => {
    expect(initialUi("ongoing").left).toBe("camera");
    expect(initialUi("finished").left).toBe("followup");
  });

  it("モバイル: 検索から招待を開くと検索を閉じ、カメラは招待を開いている間止まる", () => {
    const searching = reduceUi(
      initialUi("ongoing"),
      { type: "openSearch" },
      {
        ...live,
        isDesktop: false,
      },
    );
    expect(selectMobileView(searching)).toBe("search");
    const group = open(searching, false);
    expect(selectMobileView(group)).toBe("group");
    expect(group.left).toBe("camera");
    expect(isCameraActive(group, false)).toBe(false);
    const next = reduceUi(
      group,
      { type: "nextPerson" },
      {
        ...live,
        isDesktop: false,
      },
    );
    expect([selectMobileView(next), isCameraActive(next, false)]).toEqual([
      "scan",
      true,
    ]);
  });

  const pay = (
    ui: ReceptionUi,
    event: Parameters<typeof reducePay>[1],
    invitationId = "i",
  ) =>
    reduceUi(
      ui,
      { type: "pay", invitationId, event },
      { ...live, isDesktop: true },
    );
  const shownQr = (ui: ReceptionUi) =>
    pay(pay(ui, { type: "create" }), { type: "created", url: "u" });

  it("PC: 招待を開いてもカメラは読み続け、決済 QR の間だけ止める", () => {
    const group = open(initialUi("ongoing"), true);
    expect(isCameraActive(group, true)).toBe(true);
    const payqr = shownQr(group);
    expect([selectMobileView(payqr), isCameraActive(payqr, true)]).toEqual([
      "payqr",
      false,
    ]);
    // 次の招待を開くと決済 QR は閉じる
    expect(open(payqr, true).group?.pay).toEqual({ mode: "idle" });
  });

  it("別の招待の決済 QR の出来事や、招待を閉じたあとに届いた出来事は捨てる", () => {
    const group = open(initialUi("ongoing"), true);
    expect(shownQr(pay(group, { type: "create" }, "other"))).toEqual(
      shownQr(group),
    );
    const closed = reduceUi(
      pay(group, { type: "create" }),
      { type: "nextPerson" },
      { ...live, isDesktop: true },
    );
    expect(pay(closed, { type: "created", url: "u" })).toBe(closed);
  });

  it("終了後: QR で記録からカメラを開き、次の人で一覧に戻る", () => {
    const ctx = { status: "finished" as const, isDesktop: false };
    const camera = reduceUi(initialUi("finished"), { type: "openCamera" }, ctx);
    expect(selectMobileView(camera)).toBe("scan");
    const back = reduceUi(camera, { type: "nextPerson" }, ctx);
    expect(selectMobileView(back)).toBe("followup");
  });
});

describe("reducePay", () => {
  const shown = { mode: "shown", url: "u", exhausted: false } as const;

  it("作成中だけ QR を出し、閉じたあとに届いた結果では出し直さない", () => {
    const creating = reducePay({ mode: "idle" }, { type: "create" });
    expect(reducePay(creating, { type: "created", url: "u" })).toEqual(shown);
    expect(reducePay({ mode: "idle" }, { type: "created", url: "u" })).toEqual({
      mode: "idle",
    });
    expect(
      reducePay(creating, {
        type: "failed",
        message: "x",
        code: "checkout_unavailable",
      }),
    ).toEqual({ mode: "error", message: "x", code: "checkout_unavailable" });
  });

  it("確認を打ち切ってから、もう一度確認で再開する", () => {
    const exhausted = reducePay(shown, { type: "giveUp" });
    expect(exhausted).toEqual({ ...shown, exhausted: true });
    expect(reducePay(exhausted, { type: "recheck" })).toEqual(shown);
    // 閉じたあとの打ち切りは無視する
    expect(reducePay({ mode: "idle" }, { type: "giveUp" })).toEqual({
      mode: "idle",
    });
  });
});

describe("payErrorHint", () => {
  it("電子決済での受領を勧めるのは、決済側の理由で作れなかったときだけ", () => {
    expect(payErrorHint("checkout_unavailable")).toContain("電子決済");
    // 受領も同じ理由で失敗する
    for (const code of [
      "invalidated",
      "not_receivable",
      "not_accepted",
      "not_found",
      "forbidden",
      "network",
    ] as const) {
      expect(payErrorHint(code)).not.toContain("電子決済");
    }
  });

  it("通信できなかったときは通信を確かめるよう出す", () => {
    expect(payErrorHint("network")).toBe(networkErrorCopy.checkout.hint);
  });
});

describe("selectReceptionMode / receptionRosterScope", () => {
  it("開催中は受付、終了後は後追い、開催前は閉じる", () => {
    expect(selectReceptionMode("ongoing")).toBe("live");
    expect(selectReceptionMode("finished")).toBe("followup");
    expect(selectReceptionMode("published")).toBe("closed");
    expect(selectReceptionMode("draft")).toBe("closed");
  });

  it("開催中は出演者も全員分、終了後は出演者だけ自分の発行分に絞る", () => {
    expect(receptionRosterScope("organizer", "ongoing")).toBe("all");
    expect(receptionRosterScope("performer", "ongoing")).toBe("all");
    expect(receptionRosterScope("organizer", "finished")).toBe("all");
    expect(receptionRosterScope("performer", "finished")).toBe("own");
  });
});

describe("checkInKey", () => {
  it("グループ表示と後追いの一覧で同じ人は同じキーになる", () => {
    const roster = [item({ companions: [companion("c1", "山田 花子")] })];
    const fromGroup = selectGroup(roster[0], fees).persons.map((p) => p.key);
    const fromFollowup = flattenAttendees(roster).map((a) => a.key);
    expect(fromGroup).toEqual(fromFollowup);
    expect(fromGroup).toEqual([
      checkInKey("inv-1", { type: "guest" }),
      checkInKey("inv-1", { type: "companion", id: "c1" }),
    ]);
    // 別の招待の本人とは重ならない
    expect(checkInKey("inv-2", { type: "guest" })).not.toBe(fromGroup[0]);
  });
});

describe("selectDeviceCheckIns", () => {
  const guest: CheckInTarget = { type: "guest" };
  const c1: CheckInTarget = { type: "companion", id: "c1" };
  const checkIn: DeviceCheckIn = {
    id: "r1",
    invitationId: "inv-1",
    at: 100,
    persons: [
      { target: guest, name: "山田 太郎" },
      { target: c1, name: "山田 花子" },
    ],
  };
  const arrived = applyCheckIn(
    [item({ companions: [companion("c1", "山田 花子")] })],
    "inv-1",
    [guest, c1],
    true,
    100,
  );

  it("一覧のとおり来場済みなら記録をそのまま出す", () => {
    expect(selectDeviceCheckIns([checkIn], arrived)).toEqual([checkIn]);
  });

  it("グループ表示や後追いで取り消した人は記録から外し、全員取り消したら記録ごと消す", () => {
    const one = applyCheckIn(arrived, "inv-1", [c1], false, null);
    expect(
      selectDeviceCheckIns([checkIn], one)[0].persons.map((p) => p.name),
    ).toEqual(["山田 太郎"]);
    const none = applyCheckIn(one, "inv-1", [guest], false, null);
    expect(selectDeviceCheckIns([checkIn], none)).toEqual([]);
  });

  it("取り消したあと記録し直した人は、古い記録に含めない（新しい来場を消させない）", () => {
    const redone = applyCheckIn(
      applyCheckIn(arrived, "inv-1", [guest], false, null),
      "inv-1",
      [guest],
      true,
      200,
    );
    expect(
      selectDeviceCheckIns([checkIn], redone)[0].persons.map((p) => p.name),
    ).toEqual(["山田 花子"]);
  });
});

describe("alreadyCheckedInMessage", () => {
  it("記録済みの時刻を日本時間で添える", () => {
    expect(
      alreadyCheckedInMessage("山田 太郎", Date.UTC(2026, 11, 14, 9, 42)),
    ).toBe("山田 太郎さんはすでに来場済みです（18:42）");
  });
});
