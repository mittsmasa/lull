import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import {
  type GuestPaymentState,
  summarizeGuestPayment,
} from "@/lib/invitation-view";
import type { Receipt } from "@/lib/payment";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { InviteShell } from "./invite-parts";
import { PaymentPanelView } from "./payment-panel-view";
import type { PaymentPhase } from "./payment-phase";
import { AcceptedView } from "./view-accepted";
import { BeforeView, FullView } from "./view-before";
import { DayofView } from "./view-dayof";
import { DeclinedView } from "./view-declined";
import {
  ExpiredView,
  InvalidView,
  NotFoundView,
  PreparingView,
  RestrictedView,
} from "./view-ends";
import { MemoryView } from "./view-memory";

/** 招待状（G1）の画面ごとの見本。キャンバスの G1 / G3 シートと同じ並び */
const idle: PaymentPhase = {
  kind: "idle",
  cancelled: false,
  checkout: { status: "ready" },
};

const meta = {
  title: "Guest/Invitation",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <InviteShell>
        <Story />
      </InviteShell>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const event: InvitationForResponse["event"] = {
  id: "event-1",
  name: "酒気帯びピアノの会 vol.3",
  venue: "喫茶と酒 ふくろう",
  address: "あさひ市中央 2-1-1",
  startDatetime: "2027-02-13T19:00",
  openDatetime: "2027-02-13T18:30",
  status: "published",
  totalSeats: 40,
  showProgram: true,
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyVenue: "同じ店で",
  afterPartyStartTime: "21:00",
  afterPartyFee: 3000,
  paymentNote: "参加費はお店への場所代に充てます。",
};

const base: InvitationForResponse = {
  id: "inv-1",
  token: "token-1",
  inviterDisplayName: "佐藤 花子",
  guestName: null,
  guestEmail: null,
  status: "pending",
  invalidatedAt: null,
  respondedAt: null,
  memberId: "member-1",
  checkedIn: false,
  checkedInAt: null,
  afterPartyAttendance: null,
  paymentMethod: null,
  paidAmount: 0,
  receipts: [],
  stripeCheckoutSessionId: null,
  companions: [],
  event,
};

// 2027-02-13 18:42 JST
const at1842 = Date.UTC(2027, 1, 13, 9, 42);

/** 12/1 にカードで 3,000 円（招待状から） */
const cardReceipt: Receipt = {
  id: "receipt-card",
  amount: 3000,
  method: "stripe",
  receivedAt: Date.UTC(2026, 11, 1, 3, 10),
  checkoutSessionId: "cs_test_card",
};
/** 2/13 に受付の電子決済で 3,000 円（差額） */
const deskReceipt: Receipt = {
  id: "receipt-desk",
  amount: 3000,
  method: "electronic",
  receivedAt: Date.UTC(2027, 1, 13, 9, 50),
  checkoutSessionId: null,
};

const accepted: InvitationForResponse = {
  ...base,
  guestName: "山田 太郎",
  guestEmail: "taro.yamada@example.jp",
  status: "accepted",
  respondedAt: Date.UTC(2026, 11, 1, 3, 0),
  afterPartyAttendance: "attending",
  paymentMethod: "prepaid",
  paidAmount: 3000,
  receipts: [cardReceipt],
  companions: [
    {
      id: "c1",
      name: "山田 花子",
      checkedIn: false,
      checkedInAt: null,
      afterPartyAttending: false,
    },
    {
      id: "c2",
      name: "山田 陽太",
      checkedIn: false,
      checkedInAt: null,
      afterPartyAttending: false,
    },
  ],
};

function program(
  id: string,
  time: string | null,
  type: ProgramWithPerformers["type"],
  pieces: [string, string | null][],
  performers: string[],
  duration: number | null = null,
): ProgramWithPerformers {
  return {
    id,
    sortOrder: Number(id),
    type,
    scheduledTime: time,
    estimatedDuration: duration,
    note: null,
    performers: performers.map((name, i) => ({
      id: `${id}-p${i}`,
      memberId: `${id}-m${i}`,
      displayName: name,
    })),
    pieces: pieces.map(([title, composer], i) => ({
      id: `${id}-piece${i}`,
      sortOrder: i,
      title,
      composer,
    })),
  };
}

const programs: ProgramWithPerformers[] = [
  program("1", "19:00", "greeting", [], ["森 由紀"]),
  program(
    "2",
    "19:05",
    "performance",
    [["人形の夢と目覚め", "T. エステン"]],
    ["中村 陽菜"],
  ),
  program(
    "3",
    "19:12",
    "performance",
    [
      ["子犬のワルツ", "F. ショパン"],
      ["ノクターン 第20番", "F. ショパン"],
    ],
    ["伊藤 さくら"],
  ),
  program("4", "19:25", "intermission", [], [], 15),
  program(
    "5",
    "19:40",
    "performance",
    [["ハンガリー舞曲 第5番", "J. ブラームス"]],
    ["佐藤 花子", "高橋 健"],
  ),
  program(
    "6",
    null,
    "performance",
    [["月の光", "C. ドビュッシー"]],
    ["高橋 健"],
  ),
];

const qrPath = "/i/token-1";

export const Before: Story = {
  render: () => (
    <BeforeView
      invitation={base}
      programs={programs}
      remainingSeats={12}
      answerHref="?answer"
      stripeEnabled
    />
  ),
};

/** 帯の大きな文字に長い和文の会名が入っても崩れない（U4） */
export const BeforeLongName: Story = {
  render: () => (
    <BeforeView
      invitation={{
        ...base,
        event: {
          ...event,
          name: "第二十八回 春のピアノとヴァイオリンと歌の発表会 〜みんなで奏でる午後のひととき〜",
        },
      }}
      programs={programs}
      remainingSeats={null}
      answerHref="?answer"
      stripeEnabled
    />
  ),
};

export const Full: Story = {
  render: () => (
    <FullView
      invitation={base}
      programs={programs}
      declineHref="?answer=decline"
    />
  ),
};

const dueState = summarizeGuestPayment({
  billingTotal: 6000,
  paidAmount: 3000,
  receipts: [cardReceipt],
  stripeEnabled: true,
});

/** カードと受付の電子決済で 2 回に分けて受け取り、全額そろった */
const paidState: GuestPaymentState = {
  kind: "paid",
  billingTotal: 6000,
  paidAmount: 6000,
  receipts: [cardReceipt, deskReceipt],
};

export const Accepted: Story = {
  render: () => (
    <AcceptedView
      invitation={accepted}
      programs={programs}
      qrPath={qrPath}
      answerHref="?answer"
      payment={
        <PaymentPanelView state={dueState} phase={idle} tone="accepted" />
      }
    />
  ),
};

/** 決済から戻った直後（G3 確認中）。お支払い欄を先に出す */
export const PaymentConfirming: Story = {
  render: () => (
    <AcceptedView
      invitation={accepted}
      programs={programs}
      qrPath={qrPath}
      answerHref="?answer"
      paymentFirst
      payment={
        <PaymentPanelView
          state={dueState}
          phase={{ kind: "confirming" }}
          tone="accepted"
        />
      }
    />
  ),
};

export const PaymentUnconfirmed: Story = {
  render: () => (
    <PaymentPanelView
      state={dueState}
      phase={{ kind: "unconfirmed" }}
      tone="accepted"
    />
  ),
  decorators: [
    (S) => (
      <div className={css({ p: "22px" })}>
        <S />
      </div>
    ),
  ],
};

export const PaymentCompleted: Story = {
  render: () => (
    <PaymentPanelView
      state={paidState}
      phase={{ kind: "completed" }}
      tone="accepted"
      receivedAmount={3000}
    />
  ),
  decorators: [
    (S) => (
      <div className={css({ p: "22px" })}>
        <S />
      </div>
    ),
  ],
};

/** 決済画面を開けなかったとき（前の手続きが残っている等）は欄の中で知らせる */
export const PaymentError: Story = {
  render: () => (
    <PaymentPanelView
      state={dueState}
      phase={{
        kind: "idle",
        cancelled: false,
        checkout: {
          status: "failed",
          message:
            "お支払いの確認処理中です。しばらくしてから再読み込みしてください",
        },
      }}
      tone="accepted"
    />
  ),
  decorators: [
    (S) => (
      <div className={css({ p: "22px" })}>
        <S />
      </div>
    ),
  ],
};

export const Declined: Story = {
  render: () => (
    <DeclinedView
      invitation={{
        ...base,
        guestName: "山田 太郎",
        status: "declined",
        respondedAt: Date.UTC(2026, 11, 1, 3, 0),
      }}
      programs={programs}
      remainingSeats={12}
      answerHref="?answer=accept"
      paymentState={{ kind: "none" }}
    />
  ),
};

export const Dayof: Story = {
  render: () => (
    <DayofView
      invitation={{
        ...accepted,
        event: { ...event, status: "ongoing" },
        checkedIn: true,
        checkedInAt: at1842,
        companions: [
          { ...accepted.companions[0], checkedIn: true, checkedInAt: at1842 },
          accepted.companions[1],
        ],
      }}
      programs={programs}
      qrPath={qrPath}
      paymentState={dueState}
      payment={<PaymentPanelView state={dueState} phase={idle} tone="dayof" />}
    />
  ),
};

export const Memory: Story = {
  render: () => (
    <MemoryView
      invitation={{
        ...accepted,
        event: { ...event, status: "finished" },
        paidAmount: 6000,
        receipts: [cardReceipt, deskReceipt],
        checkedIn: true,
        checkedInAt: at1842,
        companions: accepted.companions.map((c) => ({
          ...c,
          checkedIn: true,
          checkedInAt: at1842,
        })),
      }}
      programs={programs}
      qrPath={qrPath}
      paymentState={paidState}
    />
  ),
};

export const Preparing: Story = {
  render: () => <PreparingView event={event} />,
};
export const Expired: Story = { render: () => <ExpiredView event={event} /> };
export const Invalid: Story = { render: () => <InvalidView /> };
export const Restricted: Story = {
  render: () => <RestrictedView event={event} />,
};
export const NotFound: Story = { render: () => <NotFoundView /> };
