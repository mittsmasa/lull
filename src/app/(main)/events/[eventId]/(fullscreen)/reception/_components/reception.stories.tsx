import type { Decorator, Meta, StoryObj } from "@storybook/nextjs-vite";
import type { CheckInSummary } from "@/lib/queries/invitations";
import type { DeviceCheckIn, PayQrState } from "@/lib/reception";
import type { ReceptionActions } from "./reception-actions";
import {
  type ReceptionPreset,
  ReceptionPresetProvider,
} from "./reception-preset";
import { ReceptionClosed, ReceptionScreen } from "./reception-screen";

/**
 * 受付（M9）の画面ごとの見本。キャンバスの M9-scan / group / payqr / error / search / finished と同じ並び。
 * カメラは映さず暗い面だけを出し、サーバー action は偽物に差し替える。
 * 390px と 1280px で同じストーリーを開くと、モバイルの 1 画面と PC の 2 カラムになる。
 */
const meta = {
  title: "Manage/Reception",
  component: ReceptionScreen,
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true } },
} satisfies Meta<typeof ReceptionScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 2026-12-14 18:42 JST からの分 */
const at = (minute: number) => Date.UTC(2026, 11, 14, 9, minute);

const companion = (
  id: string,
  name: string,
  over: { checkedIn?: boolean; checkedInAt?: number | null } = {},
) => ({
  id,
  name,
  checkedIn: false,
  checkedInAt: null,
  afterPartyAttending: false,
  ...over,
});

const roster = [
  {
    id: "yamada" as const,
    guestName: "山田 太郎",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(42),
    afterPartyAttendance: "attending" as const,
    paymentMethod: "onsite" as const,
    paidAmount: 0,
    receipts: [],
    companions: [
      companion("hanako", "山田 花子"),
      companion("yota", "山田 陽太"),
    ],
  },
  {
    id: "inoue" as const,
    guestName: "井上 誠",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(38),
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAmount: 2000,
    receipts: [
      {
        id: "receipt-1",
        amount: 2000,
        method: "stripe" as const,
        receivedAt: at(0),
        checkoutSessionId: null,
      },
    ],
    companions: [
      companion("yui", "山本 結衣", { checkedIn: true, checkedInAt: at(38) }),
    ],
  },
  {
    id: "yamaguchi" as const,
    guestName: "山口 健一",
    inviterDisplayName: "森 由紀",
    status: "declined" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAmount: 0,
    receipts: [],
    companions: [],
  },
  {
    id: "yamashita" as const,
    guestName: "山下 葵",
    inviterDisplayName: "森 由紀",
    status: "pending" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAmount: 0,
    receipts: [],
    companions: [],
  },
  {
    id: "sato" as const,
    guestName: "佐藤 和子",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(35),
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAmount: 1000,
    receipts: [
      {
        id: "receipt-2",
        amount: 1000,
        method: "stripe" as const,
        receivedAt: at(0),
        checkoutSessionId: null,
      },
    ],
    companions: [companion("komatsu", "小松 亮")],
  },
  {
    id: "ishikawa" as const,
    guestName: "石川 奈央",
    inviterDisplayName: "高橋 健",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAmount: 1000,
    receipts: [
      {
        id: "receipt-3",
        amount: 1000,
        method: "stripe" as const,
        receivedAt: at(0),
        checkoutSessionId: null,
      },
    ],
    companions: [],
  },
];

const summary: CheckInSummary = {
  totalAccepted: 4,
  totalCompanions: 4,
  checkedInGuests: 3,
  checkedInCompanions: 1,
};

const never = () => new Promise<never>(() => {});
const actions: ReceptionActions = {
  lookup: never,
  checkIn: never,
  bulkCheckIn: never,
  undoCheckIn: never,
  createCheckout: never,
  checkPayment: never,
  receivePayment: never,
};

const ongoing = {
  id: "event-1",
  name: "酒気帯びピアノの会",
  status: "ongoing" as const,
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 0,
};

/** 見本の一覧にある招待（プリセットで開く招待はここから選ぶ） */
type RosterId = (typeof roster)[number]["id"];

/** この端末の記録。一覧と同じ時刻・人にそろえる（そろわない分は画面に出ない） */
const checkIns: DeviceCheckIn[] = [
  {
    id: "r1",
    invitationId: "yamada" satisfies RosterId,
    at: at(42),
    persons: [{ target: { type: "guest" }, name: "山田 太郎" }],
  },
  {
    id: "r2",
    invitationId: "inoue" satisfies RosterId,
    at: at(38),
    persons: [
      { target: { type: "guest" }, name: "井上 誠" },
      { target: { type: "companion", id: "yui" }, name: "山本 結衣" },
    ],
  },
  {
    id: "r3",
    invitationId: "sato" satisfies RosterId,
    at: at(35),
    persons: [{ target: { type: "guest" }, name: "佐藤 和子" }],
  },
];

const base = {
  event: ongoing,
  summary,
  roster,
  stripeEnabled: true,
  fetchedAt: at(51),
  actions,
};

/** 途中の状態から始める（本番の props には出さない） */
const withPreset =
  (preset: ReceptionPreset): Decorator =>
  (Story) => (
    <ReceptionPresetProvider preset={preset}>
      <Story />
    </ReceptionPresetProvider>
  );

const openGroup = (
  invitationId: RosterId,
  over: { notice?: boolean; pay?: PayQrState } = {},
): ReceptionPreset["group"] => ({
  invitationId,
  notice: over.notice
    ? { kind: "already", name: "山田 太郎", at: at(42) }
    : undefined,
  pay: over.pay,
});

const checkoutUrl = "https://checkout.stripe.com/c/pay/cs_test_reception";

/** M9-scan: 読み取り待ち。この端末で最後に記録した人 */
export const Scan: Story = {
  args: base,
  decorators: [withPreset({ checkIns })],
};

/** M9-error: 欠席の招待を読んだ例。エラーはカメラの上に重ね、読み取りは止めない */
export const ScanError: Story = {
  args: base,
  decorators: [
    withPreset({
      checkIns,
      scanError: {
        code: "declined",
        who: { guestName: "鈴木 恵", inviterDisplayName: "森 由紀" },
      },
    }),
  ],
};

/** 照会が通信できなかった（デザインに無い状態。記録・取り消しの通信エラーと同じ書き方） */
export const ScanNetworkError: Story = {
  args: base,
  decorators: [withPreset({ checkIns, scanError: { code: "network" } })],
};

/** カメラの使用が拒否された（デザインに無い状態。照会エラーと同じ型） */
export const CameraDenied: Story = {
  args: base,
  decorators: [withPreset({ cameraError: "denied" })],
};

/** M9-group: 本人だけ来場済み、同伴 2 名は未記録、未払い */
export const Group: Story = {
  args: base,
  decorators: [withPreset({ checkIns, group: openGroup("yamada") })],
};

/** 同じ QR を読み直したとき。「18:42 に来場済みです」を情報として出す */
export const GroupAlreadyCheckedIn: Story = {
  args: base,
  decorators: [
    withPreset({ checkIns, group: openGroup("yamada", { notice: true }) }),
  ],
};

/** 受領済みの招待（デザインに無い状態） */
export const GroupPaid: Story = {
  args: base,
  decorators: [withPreset({ group: openGroup("inoue") })],
};

/** 決済 QR が使えない会（Stripe 未設定）。電子決済の記録だけを出す */
export const GroupWithoutCheckout: Story = {
  args: { ...base, stripeEnabled: false },
  decorators: [withPreset({ group: openGroup("yamada") })],
};

/** M9-payqr: 入金を確認している */
export const PayQr: Story = {
  args: base,
  decorators: [
    withPreset({
      group: openGroup("yamada", {
        pay: { mode: "shown", url: checkoutUrl, exhausted: false },
      }),
    }),
  ],
};

/** M9-payqr: 約 1 分で確認できなかった。QR を消して 3 つの操作 */
export const PayQrExhausted: Story = {
  args: base,
  decorators: [
    withPreset({
      group: openGroup("yamada", {
        pay: { mode: "shown", url: checkoutUrl, exhausted: true },
      }),
    }),
  ],
};

/** M9-search: 結果あり。欠席・未回答も薄く出す */
export const Search: Story = {
  args: base,
  decorators: [withPreset({ query: "山", left: "search" })],
};

/** M9-search: 0 件 */
export const SearchNoMatch: Story = {
  args: base,
  decorators: [withPreset({ query: "やまざき", left: "search" })],
};

/** M9-finished: 終了後の後追い。未来場の人を 1 人 1 行で */
export const Finished: Story = {
  args: { ...base, event: { ...ongoing, status: "finished" } },
};

/** 開催前に URL で直接開いたとき（ページは一覧を取らずにこれだけを出す） */
export const NotStarted: Story = {
  args: base,
  render: () => <ReceptionClosed eventId={ongoing.id} />,
};
