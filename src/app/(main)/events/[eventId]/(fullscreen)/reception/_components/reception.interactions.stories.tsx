import type { Decorator, Meta, StoryObj } from "@storybook/nextjs-vite";
import { type ComponentProps, useState } from "react";
import { toast } from "sonner";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { Toaster } from "@/components/ui/sonner";
import { callAction } from "@/lib/call-action";
import type {
  CheckInSummary,
  ReceptionRosterItem,
} from "@/lib/queries/invitations";
import { css } from "@/styled-system/css";
import type { ReceptionActions } from "./reception-actions";
import {
  type ReceptionPreset,
  ReceptionPresetProvider,
} from "./reception-preset";
import { ReceptionScreen } from "./reception-screen";

/**
 * 受付の操作（照会・来場の記録・取り消し）の振る舞い。サーバー action は fn() の偽物。
 * 見た目は reception.stories.tsx が持つので、ここは撮らない（vrt.skip）。
 * 決済 QR の入金確認（打ち切りと再開・重ならない確認）は poll-payment.test.ts と
 * reception.test.ts（reducePay）が持つ。
 */
const meta = {
  title: "Manage/Reception/Interactions",
  component: ReceptionScreen,
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true },
    vrt: { skip: true },
  },
  beforeEach: () => {
    toast.dismiss();
  },
} satisfies Meta<typeof ReceptionScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 2026-12-14 18:xx JST */
const at = (minute: number) => Date.UTC(2026, 11, 14, 9, minute);

const yamada: ReceptionRosterItem = {
  id: "yamada",
  guestName: "山田 太郎",
  inviterDisplayName: "佐藤 花子",
  status: "accepted",
  invalidated: false,
  checkedIn: true,
  checkedInAt: at(42),
  afterPartyAttendance: null,
  paymentMethod: "prepaid",
  paidAmount: 3000,
  receipts: [
    {
      id: "receipt-4",
      amount: 3000,
      method: "stripe" as const,
      receivedAt: at(0),
      checkoutSessionId: null,
    },
  ],
  companions: [
    {
      id: "hanako",
      name: "山田 花子",
      checkedIn: false,
      checkedInAt: null,
      afterPartyAttending: false,
    },
    {
      id: "yota",
      name: "山田 陽太",
      checkedIn: false,
      checkedInAt: null,
      afterPartyAttending: false,
    },
  ],
};

/** 会費をまだ受け取っていない招待 */
const unpaid: ReceptionRosterItem = {
  ...yamada,
  paidAmount: 0,
  receipts: [],
};

const summary: CheckInSummary = {
  totalAccepted: 1,
  totalCompanions: 2,
  checkedInGuests: 1,
  checkedInCompanions: 0,
};

const never = () => new Promise<never>(() => {});
/** action に届いて、結果が返った */
const sent = <T,>(result: T) => ({ sent: true as const, result });
/** 通信が切れて、action の結果を受け取れなかった */
const unsent = () =>
  callAction<never>(async () => {
    throw new TypeError("Failed to fetch");
  });
const actions = (over: Partial<ReceptionActions> = {}): ReceptionActions => ({
  lookup: fn(never),
  checkIn: fn(never),
  bulkCheckIn: fn(never),
  undoCheckIn: fn(never),
  createCheckout: fn(never),
  checkPayment: fn(never),
  receivePayment: fn(never),
  ...over,
});

const SCANNED = "https://lull.example/i/tok-scanned";

const base = {
  event: {
    id: "event-1",
    name: "酒気帯びピアノの会",
    status: "ongoing" as const,
    attendanceFee: 1000,
    afterPartyEnabled: false,
    afterPartyFee: 0,
  },
  summary,
  roster: [yamada],
  stripeEnabled: true,
  fetchedAt: at(51),
  // カメラの代わりに、押すと QR を読んだことにするボタン
  renderCamera: ({ onScan }: { onScan: (text: string) => void }) => (
    <button
      type="button"
      className={css({ size: "full", color: "paper" })}
      onClick={() => onScan(SCANNED)}
    >
      QR を読む（テスト）
    </button>
  ),
};

let ids = 0;
const withPreset =
  (preset: ReceptionPreset = {}): Decorator =>
  (Story) => (
    <ReceptionPresetProvider
      preset={{
        clock: { now: () => at(50), newId: () => `c${++ids}` },
        ...preset,
      }}
    >
      <Story />
      <Toaster />
    </ReceptionPresetProvider>
  );

const groupOpen = withPreset({
  group: { invitationId: "yamada" },
});

const body = () => within(document.body);

/** モバイルの「この端末で最後に記録」の欄（aria-label 付きの section） */
const lastCheckIn = () => body().queryByLabelText("この端末で最後に記録");

/** 照会のエラーは、誰の招待かと受付がすることを出す */
export const LookupError: Story = {
  args: {
    ...base,
    actions: actions({
      lookup: fn(async () =>
        sent({
          ok: false as const,
          code: "declined" as const,
          error: "この招待は欠席で回答されています",
          who: { guestName: "鈴木 恵", inviterDisplayName: "森 由紀" },
        }),
      ),
    }),
  },
  decorators: [withPreset()],
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /QR を読む/ }));
    await expect(args.actions.lookup).toHaveBeenCalledWith("tok-scanned");
    await expect(
      await canvas.findByText("この招待は欠席で回答されています"),
    ).toBeInTheDocument();
    await expect(
      canvas.getByText(/鈴木 恵さん ・ 招待: 森 由紀。/),
    ).toBeInTheDocument();
  },
};

/** 照会が通信できなかったら「見つからない」ではなく通信のエラーとして出す */
/** LookupNetworkError で進める時刻（ms） */
let lookupElapsed = 0;
export const LookupNetworkError: Story = {
  args: {
    ...base,
    actions: actions({
      lookup: fn(unsent),
    }),
  },
  decorators: [
    withPreset({
      clock: { now: () => at(50) + lookupElapsed, newId: () => `c${++ids}` },
    }),
  ],
  play: async ({ args, canvas }) => {
    lookupElapsed = 0;
    await userEvent.click(canvas.getByRole("button", { name: /QR を読む/ }));
    await expect(
      await canvas.findByText("照会できませんでした"),
    ).toBeInTheDocument();
    await expect(canvas.queryByText("招待が見つかりません")).toBeNull();
    // 失敗の直後に同じ QR を読んでも、すぐには照会し直さない
    lookupElapsed = 1000;
    await userEvent.click(canvas.getByRole("button", { name: /QR を読む/ }));
    await expect(args.actions.lookup).toHaveBeenCalledTimes(1);
    // 同じ QR を見せたままでも、3 秒たてば照会し直す
    lookupElapsed = 3000;
    await userEvent.click(canvas.getByRole("button", { name: /QR を読む/ }));
    await waitFor(() => expect(args.actions.lookup).toHaveBeenCalledTimes(2));
  },
};

/** ほかの端末が先に記録していた人は、この端末の記録にせず「すでに来場済み」と出す */
export const AlreadyCheckedIn: Story = {
  args: {
    ...base,
    actions: actions({
      checkIn: fn(async () =>
        sent({
          ok: true as const,
          summary: { ...summary, checkedInCompanions: 1 },
          checkedInAt: at(40),
          updated: false,
        }),
      ),
    }),
  },
  decorators: [groupOpen],
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "山田 花子の来場を記録" }),
    );
    await expect(
      await body().findByText("山田 花子さんはすでに来場済みです（18:40）"),
    ).toBeInTheDocument();
    // 一覧は来場済みに直すが、記録のトースト・取り消し・端末の記録は出さない
    await expect(
      await canvas.findByRole("button", {
        name: "山田 花子の来場の記録を取り消す",
      }),
    ).toBeInTheDocument();
    await expect(body().queryByText(/の来場を記録しました/)).toBeNull();
    await expect(lastCheckIn()).toBeFalsy();
  },
};

/** 記録が通信できなかったら、通信を確かめるよう出す */
export const CheckInNetworkError: Story = {
  args: {
    ...base,
    actions: actions({
      checkIn: fn(unsent),
    }),
  },
  decorators: [groupOpen],
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "山田 花子の来場を記録" }),
    );
    await expect(
      await body().findByText("記録できませんでした"),
    ).toBeInTheDocument();
    await expect(lastCheckIn()).toBeFalsy();
  },
};

/** 決済 QR を作る通信が切れたら、理由を出してグループ表示に残る */
export const CheckoutNetworkError: Story = {
  args: {
    ...base,
    roster: [unpaid],
    actions: actions({ createCheckout: fn(unsent) }),
  },
  decorators: [groupOpen],
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "決済 QR を出す" }),
    );
    await expect(
      await canvas.findByText("決済 QR を準備できませんでした"),
    ).toBeInTheDocument();
  },
};

/** 電子決済の受領を記録する通信が切れたら、記録できなかったと出す */
export const ReceiveNetworkError: Story = {
  args: {
    ...base,
    roster: [unpaid],
    actions: actions({ receivePayment: fn(unsent) }),
  },
  decorators: [groupOpen],
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "電子決済で受領を記録" }),
    );
    await userEvent.click(canvas.getByRole("button", { name: "記録する" }));
    await expect(
      await body().findByText("受領を記録できませんでした"),
    ).toBeInTheDocument();
  },
};

/**
 * 呼ぶたびに次の結果を返す偽物。Storybook はストーリーの前に fn() を reset し
 * mockImplementationOnce を消すので、順番は実装の中で数える
 */
function inOrder<R>(...results: (() => Promise<R>)[]) {
  let i = 0;
  return fn(() => results[Math.min(i++, results.length - 1)]());
}

const checkedIn = (minute: number) => async () =>
  sent({
    ok: true as const,
    summary: { ...summary, checkedInCompanions: 1 },
    checkedInAt: at(minute),
    updated: true,
  });
const undone = async () => sent({ ok: true as const, summary });

/** トーストの「取り消す」で取り消すと、この端末の記録からも消える */
export const ToastUndoRemovesDeviceCheckIn: Story = {
  args: {
    ...base,
    actions: actions({
      checkIn: fn(checkedIn(45)),
      undoCheckIn: fn(undone),
    }),
  },
  decorators: [groupOpen],
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "山田 花子の来場を記録" }),
    );
    const message = await body().findByText(
      "山田 花子さんの来場を記録しました",
    );
    await expect(lastCheckIn()).toHaveTextContent("山田 花子");
    const toastEl = message.closest("[data-sonner-toast]") as HTMLElement;
    await userEvent.click(
      within(toastEl).getByRole("button", { name: "取り消す" }),
    );
    await expect(
      await body().findByText("来場の記録を取り消しました"),
    ).toBeInTheDocument();
    await expect(args.actions.undoCheckIn).toHaveBeenCalledWith(
      "yamada",
      "companion",
      "hanako",
    );
    await waitFor(() => expect(lastCheckIn()).toBeFalsy());
  },
};

/**
 * グループ表示の行で取り消しても、この端末の記録から消える。
 * 記録し直したあと古いトーストの「取り消す」を押しても、新しい来場は消さない
 */
export const RowUndoKeepsDeviceCheckInsInSync: Story = {
  args: {
    ...base,
    actions: actions({
      checkIn: inOrder(checkedIn(45), checkedIn(47)),
      undoCheckIn: fn(undone),
    }),
  },
  decorators: [groupOpen],
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "山田 花子の来場を記録" }),
    );
    const first = (
      await body().findByText("山田 花子さんの来場を記録しました")
    ).closest("[data-sonner-toast]") as HTMLElement;
    await userEvent.click(
      await canvas.findByRole("button", {
        name: "山田 花子の来場の記録を取り消す",
      }),
    );
    await waitFor(() => expect(lastCheckIn()).toBeFalsy());

    // 記録し直す（18:47）
    await userEvent.click(
      await canvas.findByRole("button", { name: "山田 花子の来場を記録" }),
    );
    await waitFor(() => expect(lastCheckIn()).toHaveTextContent("18:47"));

    // 18:45 の記録のトーストから取り消しても、18:47 の来場は消さない
    await userEvent.click(
      within(first).getByRole("button", { name: "取り消す" }),
    );
    await expect(
      await body().findByText("この記録はすでに取り消されています"),
    ).toBeInTheDocument();
    await expect(args.actions.undoCheckIn).toHaveBeenCalledTimes(1);
    await expect(lastCheckIn()).toHaveTextContent("18:47");
  },
};

/** まとめて記録した 2 人を取り消す途中で失敗したら、取り消せた人だけを記録から外す */
export const PartialUndoFailure: Story = {
  args: {
    ...base,
    actions: actions({
      bulkCheckIn: fn(async () =>
        sent({
          ok: true as const,
          summary: { ...summary, checkedInCompanions: 2 },
          checkedInAt: at(46),
          guest: { updated: false },
          companions: [
            { id: "hanako", updated: true },
            { id: "yota", updated: true },
          ],
        }),
      ),
      undoCheckIn: inOrder<
        | Awaited<ReturnType<typeof undone>>
        | {
            sent: true;
            result: {
              ok: false;
              code: "companion_not_found";
              error: string;
            };
          }
      >(undone, async () =>
        sent({
          ok: false as const,
          code: "companion_not_found" as const,
          error: "同伴者が見つかりません",
        }),
      ),
    }),
  },
  decorators: [groupOpen],
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "残り 2 名の来場を記録" }),
    );
    const message = await body().findByText(
      "山田 花子さんほか 1 名の来場を記録しました",
    );
    await expect(lastCheckIn()).toHaveTextContent("山田 花子 ほか 1 名");
    await userEvent.click(
      within(message.closest("[data-sonner-toast]") as HTMLElement).getByRole(
        "button",
        { name: "取り消す" },
      ),
    );
    await expect(
      await body().findByText("同伴者が見つかりません"),
    ).toBeInTheDocument();
    await expect(args.actions.undoCheckIn).toHaveBeenCalledTimes(2);
    // 取り消せた花子だけ未記録に戻り、陽太はこの端末の記録に残る
    await expect(
      await canvas.findByRole("button", { name: "山田 花子の来場を記録" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(lastCheckIn()).toHaveTextContent("山田 陽太"));
    await expect(lastCheckIn()).not.toHaveTextContent("ほか");
  },
};

/** 再取得で roster が変わったことにするため、押すと一覧を空にするボタンを添える */
function RosterShrinks(props: ComponentProps<typeof ReceptionScreen>) {
  const [roster, setRoster] = useState(props.roster);
  return (
    <>
      <button type="button" onClick={() => setRoster([])}>
        一覧を取り直す（テスト）
      </button>
      <ReceptionScreen {...props} roster={roster} />
    </>
  );
}

/** 開いている招待が一覧から消えても空の画面にせず、次の人へ戻れる */
export const GroupRemovedFromRoster: Story = {
  args: { ...base, actions: actions() },
  decorators: [groupOpen],
  render: (args) => <RosterShrinks {...args} />,
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "一覧を取り直す（テスト）" }),
    );
    await expect(
      await canvas.findByText("この招待は一覧から外れました"),
    ).toBeInTheDocument();
    const next = canvas.getAllByRole("button", { name: "次の人" });
    await userEvent.click(next[next.length - 1]);
    await expect(canvas.queryByText("この招待は一覧から外れました")).toBeNull();
  },
};
