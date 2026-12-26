import { type Browser, expect, type Page } from "@playwright/test";
import {
  transitionConfirmLabels,
  transitionLabels,
} from "../../src/lib/event-status";

export const BASE_URL = `http://localhost:${process.env.E2E_PORT ?? 3000}`;
export const ORGANIZER_STATE = "e2e/.auth/organizer.json";
export const PERFORMER_STATE = "e2e/.auth/performer.json";

// 同名トーストが連続表示されても strict mode violation にしない
export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByText(text).first()).toBeVisible();
}

// ゲスト（未ログイン）用のブラウザコンテキスト。手動で作るコンテキストには
// playwright.config.ts の use が適用されないため baseURL を明示する
export function newGuestContext(browser: Browser) {
  return browser.newContext({ baseURL: BASE_URL, locale: "ja-JP" });
}

export function newPerformerContext(browser: Browser) {
  return browser.newContext({
    baseURL: BASE_URL,
    locale: "ja-JP",
    storageState: PERFORMER_STATE,
  });
}

type CreateEventOptions = {
  name: string;
  venue?: string;
  date?: string;
  startTime?: string;
  openTime?: string;
  seats?: number | "unlimited";
};

// 開催日の既定値（実行日の 30 日後、JST の YYYY-MM-DD）。
// 過去の開催日ではイベントを作れないため、固定の日付は書かない
function defaultEventDate(): string {
  const date = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  return date.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}

// イベント作成（M2 /events/new）からイベントを作り、イベント ID を返す。
// 作成するとそのイベントのホーム（M3）へ移る
export async function createEvent(
  page: Page,
  options: CreateEventOptions,
): Promise<string> {
  await page.goto("/events/new");
  await page.getByLabel("発表会の名前").fill(options.name);
  await page.getByLabel("開催日").fill(options.date ?? defaultEventDate());
  await page.getByLabel("開演").fill(options.startTime ?? "14:00");
  if (options.openTime) {
    await page.getByLabel("開場").fill(options.openTime);
  }
  await page.getByLabel("会場").fill(options.venue ?? "小さなホール");
  // 座席数は空欄なら無制限
  if (options.seats !== "unlimited") {
    await page.getByLabel("座席数").fill(String(options.seats ?? 3));
  }
  await page.getByRole("button", { name: "作成する", exact: true }).click();
  await page.waitForURL(
    (url) =>
      /^\/events\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith("/new"),
  );
  const eventId = new URL(page.url()).pathname.split("/").pop();
  if (!eventId) throw new Error("イベント ID を URL から取得できませんでした");
  return eventId;
}

type EventFeeOptions = {
  attendanceFee?: number;
  afterParty?: { venue?: string; startTime?: string; fee: number };
  paymentNote?: string;
};

// 設定（M4）で参加費・懇親会を設定して保存する
export async function setEventFees(
  page: Page,
  eventId: string,
  options: EventFeeOptions,
) {
  await page.goto(`/events/${eventId}/settings`);
  if (options.attendanceFee !== undefined) {
    await page
      .getByLabel("参加費（1 人あたり・円）")
      .fill(String(options.attendanceFee));
  }
  if (options.afterParty) {
    const partySwitch = page.getByRole("switch", { name: "懇親会を開く" });
    if ((await partySwitch.getAttribute("aria-checked")) !== "true") {
      await partySwitch.click();
    }
    if (options.afterParty.venue) {
      await page
        .getByLabel("会場", { exact: true })
        .fill(options.afterParty.venue);
    }
    if (options.afterParty.startTime) {
      await page
        .getByLabel("開始", { exact: true })
        .fill(options.afterParty.startTime);
    }
    await page
      .getByLabel("会費（1 人あたり・円）")
      .fill(String(options.afterParty.fee));
  }
  if (options.paymentNote !== undefined) {
    await page.getByLabel("支払いの案内").fill(options.paymentNote);
  }
  // 設定のフォームの中に限る。PC では見出しと末尾に同じ送信ボタンが並ぶため、見出しの方を押す
  const form = page.getByRole("form", { name: "発表会の設定" });
  await form.getByRole("button", { name: "保存する" }).first().click();
  // 保存の知らせはモバイル用（md:hidden）と PC 用の 2 つ。表示されている方だけを見る
  await expect(
    form.getByRole("status").filter({ hasText: "保存しました" }),
  ).toBeVisible();
}

// 段階を変える。ホームの帯の横のボタンを押し、確認ダイアログの主ボタンで確定する。
// 引数は確認の主ボタンの文言（公開する / 開催を始める / 終了する / 下書きに戻す）。
// 帯のボタンの文言は画面と同じ表（transitionLabels / transitionConfirmLabels）から引く
const TRANSITION_TRIGGERS: Record<string, string> = Object.fromEntries(
  (Object.keys(transitionLabels) as (keyof typeof transitionLabels)[]).map(
    (status) => [transitionConfirmLabels[status], transitionLabels[status]],
  ),
);

export async function changeEventStatus(
  page: Page,
  eventId: string,
  confirmLabel: string,
) {
  const trigger = TRANSITION_TRIGGERS[confirmLabel];
  if (!trigger) throw new Error(`未知の段階の操作です: ${confirmLabel}`);
  await page.goto(`/events/${eventId}`);
  await page.getByRole("button", { name: trigger, exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: confirmLabel, exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

// クリップボードにコピーされた招待文から URL のパス部分を取り出す
async function readInvitationPath(page: Page): Promise<string> {
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const url = clip.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error(`招待リンクを取得できませんでした: ${clip}`);
  return new URL(url).pathname;
}

// ゲスト招待リンクを発行して /i/{token} のパスを返す（M7「招待を作る」のシート）
export async function inviteGuest(
  page: Page,
  eventId: string,
  guestName?: string,
): Promise<string> {
  await page.goto(`/events/${eventId}/invitations`);
  // 見出しと空状態の 2 箇所に同名ボタンがあるため first で拾う
  await page.getByRole("button", { name: "招待を作る" }).first().click();
  const dialog = page.getByRole("dialog", { name: "招待を作る" });
  if (guestName) {
    await dialog.getByLabel("宛名（任意）").fill(guestName);
  }
  await dialog.getByRole("button", { name: "リンクを作ってコピー" }).click();
  await expectToast(page, /招待リンク（未回答）をコピーしました/);
  await expect(dialog).toHaveCount(0);
  return readInvitationPath(page);
}

// 出演者招待リンクを発行して /join/{token} のパスを返す。
// PC（e2e の画面幅）は M5 の表の下にある「出演者を招く」欄で作る
export async function invitePerformer(
  page: Page,
  eventId: string,
  displayName: string,
): Promise<string> {
  await page.goto(`/events/${eventId}/performers`);
  await page.getByLabel("相手の表示名").fill(displayName);
  await page.getByRole("button", { name: "リンクを作ってコピー" }).click();
  await expectToast(
    page,
    `${displayName}さんへの招待リンク（未参加）をコピーしました`,
  );
  return readInvitationPath(page);
}

export type GuestResponse = {
  name: string;
  email: string;
  attendance: "accept" | "decline";
  companions?: string[];
  afterParty?: boolean;
  afterPartyCompanions?: string[];
};

// 招待状の回答シート（?answer で開く）を返す。初回は「出欠の回答」、変更は「回答の変更」
export function answerSheet(page: Page) {
  return page.getByRole("dialog", { name: /出欠の回答|回答の変更/ });
}

// 招待状の回答シートを開いて入力する（送信はしない）。
// 招待状の状態ごとに入口の文言が違う（回答前・満席・出席・欠席）ので、出ているものを押す
export async function fillGuestResponse(page: Page, response: GuestResponse) {
  const sheet = answerSheet(page);
  const entry = page.getByRole("link", {
    name: /^(出欠を回答する|欠席を伝える|変更する|出席に変更する)$/,
  });
  // 招待ページは静的シェルを先に返し、本体は後から流れてくる。
  // `isVisible()` は待たない即時判定なので、先にどちらかが現れるまで待つ
  await sheet.or(entry).first().waitFor();
  if (!(await sheet.isVisible().catch(() => false))) {
    await entry.click();
  }
  await sheet.waitFor();
  // 出欠はラジオを見た目のボタン（label）で包んでいる。押すのは label
  const attendance = response.attendance === "accept" ? "出席" : "欠席";
  await sheet
    .locator("label")
    .filter({ hasText: new RegExp(`^${attendance}$`) })
    .click();
  await expect(sheet.getByRole("radio", { name: attendance })).toBeChecked();
  await sheet.getByLabel(/^お名前/).fill(response.name);
  // 変更時はメールアドレスが読み取り専用（回答後は変えられない）
  const email = sheet.getByLabel("メールアドレス");
  if (!(await email.getAttribute("readonly").then((v) => v !== null))) {
    await email.fill(response.email);
  }
  for (const [index, companion] of (response.companions ?? []).entries()) {
    await sheet.getByRole("button", { name: /^同伴者を追加/ }).click();
    await sheet.getByLabel(`同伴者 ${index + 1} のお名前`).fill(companion);
  }
  // 本人の懇親会はチェック 1 つ。チェックしなければ不参加で送られる
  if (response.afterParty !== undefined) {
    await sheet
      .getByRole("checkbox", { name: "本人の懇親会" })
      .setChecked(response.afterParty);
  }
  for (const companion of response.afterPartyCompanions ?? []) {
    await sheet.getByRole("checkbox", { name: `${companion}の懇親会` }).check();
  }
}

export async function submitGuestResponse(page: Page) {
  await answerSheet(page)
    .getByRole("button", {
      name: /^(この内容で回答する|この内容で変更する|欠席で回答する)$/,
    })
    .click();
}

export async function respondAsGuest(
  page: Page,
  invitationPath: string,
  response: GuestResponse,
) {
  await page.goto(invitationPath);
  await fillGuestResponse(page, response);
  await submitGuestResponse(page);
  await expectToast(page, "回答を受け取りました");
  // 回答を送るとシートが閉じて招待状に戻る
  await expect(answerSheet(page)).toHaveCount(0);
}

// 招待（M7）の上にある発表会全体の 1 行の集計を検証する
// 例: 「出席 2 名 / 3 席（残り 1 席）・未回答 0 組・欠席 1 組」
export async function expectInvitationSummary(page: Page, text: string) {
  await expect(
    page.getByRole("region", { name: "発表会全体の集計" }),
  ).toContainText(text);
}

// 招待一覧（PC の表）の行を名前で特定する
export function invitationRow(page: Page, guestName: string) {
  return page.getByRole("row").filter({ hasText: guestName });
}

// 一覧の名前から招待の詳細（M8、一覧の上のパネル）を開き、パネルを返す
export async function openInvitation(page: Page, guestName: string) {
  await invitationRow(page, guestName)
    .getByRole("link", { name: guestName, exact: true })
    .click();
  const panel = page.getByRole("dialog", { name: new RegExp(guestName) });
  await panel.waitFor();
  return panel;
}

// 招待の詳細を閉じて一覧に戻る
export async function closeInvitation(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

// 招待の詳細（M8）を開いて操作し、確認（alertdialog）で実行してから一覧に戻る
export async function runInvitationAction(
  page: Page,
  guestName: string,
  actionLabel: string,
  confirmLabel: string,
) {
  const panel = await openInvitation(page, guestName);
  await panel.getByRole("button", { name: actionLabel, exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await confirm
    .getByRole("button", { name: confirmLabel, exact: true })
    .click();
  await expect(confirm).toHaveCount(0);
  await closeInvitation(page);
}
