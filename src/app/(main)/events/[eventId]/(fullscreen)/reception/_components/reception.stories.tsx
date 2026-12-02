import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { CheckInSummary } from "@/lib/queries/invitations";
import type { ReceptionActions } from "./reception-actions";
import { ReceptionScreen } from "./reception-screen";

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
    id: "yamada",
    guestName: "山田 太郎",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(42),
    afterPartyAttendance: "attending" as const,
    paymentMethod: "onsite" as const,
    paidAt: null,
    paidMethod: null,
    paidAmount: null,
    companions: [
      companion("hanako", "山田 花子"),
      companion("yota", "山田 陽太"),
    ],
  },
  {
    id: "inoue",
    guestName: "井上 誠",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(38),
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAt: at(0),
    paidMethod: "stripe" as const,
    paidAmount: 2000,
    companions: [
      companion("yui", "山本 結衣", { checkedIn: true, checkedInAt: at(38) }),
    ],
  },
  {
    id: "yamaguchi",
    guestName: "山口 健一",
    inviterDisplayName: "森 由紀",
    status: "declined" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAt: null,
    paidMethod: null,
    paidAmount: null,
    companions: [],
  },
  {
    id: "yamashita",
    guestName: "山下 葵",
    inviterDisplayName: "森 由紀",
    status: "pending" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAt: null,
    paidMethod: null,
    paidAmount: null,
    companions: [],
  },
  {
    id: "sato",
    guestName: "佐藤 和子",
    inviterDisplayName: "佐藤 花子",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: true,
    checkedInAt: at(35),
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAt: at(0),
    paidMethod: "stripe" as const,
    paidAmount: 1000,
    companions: [companion("komatsu", "小松 亮")],
  },
  {
    id: "ishikawa",
    guestName: "石川 奈央",
    inviterDisplayName: "高橋 健",
    status: "accepted" as const,
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: "prepaid" as const,
    paidAt: at(0),
    paidMethod: "stripe" as const,
    paidAmount: 1000,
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
  undo: never,
  createCheckout: never,
  paymentStatus: never,
  recordPayment: never,
};

const ongoing = {
  id: "event-1",
  name: "酒気帯びピアノの会",
  status: "ongoing" as const,
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 0,
};

const records = [
  {
    id: "r1",
    invitationId: "yamada",
    label: "山田 太郎",
    at: at(42),
    targets: [{ type: "guest" as const }],
  },
  {
    id: "r2",
    invitationId: "inoue",
    label: "井上 誠 ほか 1 名",
    at: at(38),
    targets: [{ type: "guest" as const }],
  },
  {
    id: "r3",
    invitationId: "sato",
    label: "佐藤 和子",
    at: at(35),
    targets: [{ type: "guest" as const }],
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

const groupUi = (notice: boolean) => ({
  left: "camera" as const,
  group: {
    invitationId: "yamada",
    notice: notice
      ? { kind: "already" as const, name: "山田 太郎", at: at(42) }
      : null,
  },
  payQr: false,
});

/** M9-scan: 読み取り待ち。この端末で最後に記録した人 */
export const Scan: Story = { args: { ...base, initial: { records } } };

/** M9-error: 欠席の招待を読んだ例。エラーはカメラの上に重ね、読み取りは止めない */
export const ScanError: Story = {
  args: {
    ...base,
    initial: {
      records,
      scanError: {
        code: "declined",
        guestName: "鈴木 恵",
        inviterDisplayName: "森 由紀",
      },
    },
  },
};

/** カメラの使用が拒否された（デザインに無い状態。照会エラーと同じ型） */
export const CameraDenied: Story = {
  args: { ...base, initial: { cameraError: "denied" } },
};

/** M9-group: 本人だけ来場済み、同伴 2 名は未記録、未払い */
export const Group: Story = {
  args: { ...base, initial: { records, ui: groupUi(false) } },
};

/** 同じ QR を読み直したとき。「18:42 に来場済みです」を情報として出す */
export const GroupAlreadyCheckedIn: Story = {
  args: { ...base, initial: { records, ui: groupUi(true) } },
};

/** 受領済みの招待（デザインに無い状態） */
export const GroupPaid: Story = {
  args: {
    ...base,
    initial: {
      ui: { ...groupUi(false), group: { invitationId: "inoue", notice: null } },
    },
  },
};

/** 決済 QR が使えない会（Stripe 未設定）。電子決済の記録だけを出す */
export const GroupWithoutCheckout: Story = {
  args: { ...base, stripeEnabled: false, initial: { ui: groupUi(false) } },
};

/** M9-payqr: 入金を確認している */
export const PayQr: Story = {
  args: {
    ...base,
    initial: {
      ui: { ...groupUi(false), payQr: true },
      payQr: {
        mode: "shown",
        url: "https://checkout.stripe.com/c/pay/cs_test_reception",
        exhausted: false,
      },
    },
  },
};

/** M9-payqr: 約 1 分で確認できなかった。QR を消して 3 つの操作 */
export const PayQrExhausted: Story = {
  args: {
    ...base,
    initial: {
      ui: { ...groupUi(false), payQr: true },
      payQr: {
        mode: "shown",
        url: "https://checkout.stripe.com/c/pay/cs_test_reception",
        exhausted: true,
      },
    },
  },
};

/** M9-search: 結果あり。欠席・未回答も薄く出す */
export const Search: Story = {
  args: {
    ...base,
    initial: {
      query: "山",
      ui: { left: "search", group: null, payQr: false },
    },
  },
};

/** M9-search: 0 件 */
export const SearchNoMatch: Story = {
  args: {
    ...base,
    initial: {
      query: "やまざき",
      ui: { left: "search", group: null, payQr: false },
    },
  },
};

/** M9-finished: 終了後の後追い。未来場の人を 1 人 1 行で */
export const Finished: Story = {
  args: { ...base, event: { ...ongoing, status: "finished" } },
};

/** 開催前に URL で直接開いたとき */
export const NotStarted: Story = {
  args: { ...base, event: { ...ongoing, status: "published" } },
};
