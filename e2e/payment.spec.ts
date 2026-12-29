import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  changeEventStatus,
  closeInvitation,
  createEvent,
  expectToast,
  inviteGuest,
  newGuestContext,
  ORGANIZER_STATE,
  openInvitation,
  respondAsGuest,
  setEventFees,
} from "./helpers/app";
import {
  deliverWebhook,
  FAKE_STRIPE_URL,
  latestPayUrl,
  payWithoutReturning,
  sessionIdOf,
} from "./helpers/stripe";

// D. 支払い
//
// Stripe の代わりに e2e/fake-stripe.ts を相手にする。webhook は
// deliverWebhook を呼んだときだけ届く

test.use({ storageState: ORGANIZER_STATE });
test.describe.configure({ mode: "serial" });

const run = Date.now().toString(36);
let eventId: string;
let returnedPath: string;

const paymentPanel = (page: Page) =>
  page.getByRole("region", { name: "お支払い" });
const payButton = (page: Page) =>
  page.getByRole("button", { name: /カードで支払う$/ });

// 招待を作って出席で回答する。招待状のパスを返す
async function acceptedGuest(browser: Browser, page: Page, name: string) {
  const path = await inviteGuest(page, eventId, name);
  const context = await newGuestContext(browser);
  await respondAsGuest(await context.newPage(), path, {
    name,
    email: "pay-test@example.com",
    attendance: "accept",
  });
  await context.close();
  return path;
}

// 招待状から支払い画面へ進み、請求額を確かめて、その URL を返す
async function openCheckout(page: Page, amount: number): Promise<string> {
  await payButton(page).click();
  await page.waitForURL(`${FAKE_STRIPE_URL}/pay/*`);
  await expect(page.getByText(`合計 ${amount} 円`)).toBeVisible();
  return page.url();
}

// 主催者の画面で、受領の記録の行数を確かめる
async function expectReceipts(page: Page, guestName: string, count: number) {
  await page.goto(`/events/${eventId}/invitations`);
  const panel = await openInvitation(page, guestName);
  const money = panel.getByRole("region", { name: "Money" });
  await expect(money.getByText("支払い済み", { exact: true })).toBeVisible();
  await expect(money.getByText(/^− /)).toHaveCount(count);
  await closeInvitation(page);
}

test("準備: 参加費 500 円のイベントを公開する", async ({ page }) => {
  eventId = await createEvent(page, { name: `決済検証 ${run}`, seats: 10 });
  await setEventFees(page, eventId, { attendanceFee: 500 });
  await changeEventStatus(page, eventId, "公開する");
});

test("D1: webhook が届かなくても、招待状に戻れば支払い済みになる", async ({
  browser,
  page,
}) => {
  returnedPath = await acceptedGuest(browser, page, "決済太郎");
  const context = await newGuestContext(browser);
  const guest = await context.newPage();
  await guest.goto(returnedPath);
  const sessionId = sessionIdOf(await openCheckout(guest, 500));
  await guest.getByRole("button", { name: "支払う" }).click();
  await guest.waitForURL(/payment=success/);
  await expect(paymentPanel(guest)).toContainText("500 円を受け取りました。");

  // 開き直しても支払い済みのまま
  await guest.goto(returnedPath);
  await expect(paymentPanel(guest)).toContainText("支払い済み");
  await expect(payButton(guest)).toHaveCount(0);
  await context.close();

  // 遅れて webhook が届いても、受領は 1 回分のまま
  await deliverWebhook(page.request, sessionId);
  await expectReceipts(page, "決済太郎", 1);
});

test("D2: 支払い後に同伴者を足すと、差額だけを支払う", async ({
  browser,
  page,
}) => {
  const context = await newGuestContext(browser);
  const guest = await context.newPage();
  await respondAsGuest(guest, returnedPath, {
    name: "決済太郎",
    email: "pay-test@example.com",
    attendance: "accept",
    companions: ["決済次郎"],
  });
  await expect(paymentPanel(guest)).toContainText("差額だけをお支払いください");
  await openCheckout(guest, 500);
  await guest.getByRole("button", { name: "支払う" }).click();
  await expect(paymentPanel(guest)).toContainText("1,000 円 / 1,000 円");
  await context.close();
  await expectReceipts(page, "決済太郎", 2);
});

test("D3: 招待状に戻らなくても、webhook が届けば支払い済みになる", async ({
  browser,
  page,
}) => {
  const path = await acceptedGuest(browser, page, "通知花子");
  const context = await newGuestContext(browser);
  const guest = await context.newPage();
  await guest.goto(path);
  const payUrl = await openCheckout(guest, 500);
  await payWithoutReturning(guest.request, payUrl);
  await guest.goto(path);
  await expect(payButton(guest)).toBeVisible();

  await deliverWebhook(guest.request, sessionIdOf(payUrl));
  // 同じ通知が 2 回届いても、受領は 1 回分のまま
  await deliverWebhook(guest.request, sessionIdOf(payUrl));
  await guest.reload();
  await expect(paymentPanel(guest)).toContainText("支払い済み");
  await context.close();
  await expectReceipts(page, "通知花子", 1);
});

test("D4: 取り消して戻ってもう一度進むと、前の支払い画面は使えなくなる", async ({
  browser,
  page,
}) => {
  const path = await acceptedGuest(browser, page, "取消三郎");
  const context = await newGuestContext(browser);
  const guest = await context.newPage();
  await guest.goto(path);
  const firstUrl = await openCheckout(guest, 500);
  await guest.getByRole("link", { name: "戻る" }).click();
  await expect(paymentPanel(guest)).toContainText(
    "お支払いは取り消されました。",
  );

  const secondUrl = await openCheckout(guest, 500);
  expect(secondUrl).not.toBe(firstUrl);
  await guest.goto(firstUrl);
  await expect(guest.getByText("この決済ページは使えません")).toBeVisible();

  await guest.goto(secondUrl);
  await guest.getByRole("button", { name: "支払う" }).click();
  await expect(paymentPanel(guest)).toContainText("500 円を受け取りました。");
  await context.close();
  await expectReceipts(page, "取消三郎", 1);
});

test("D5: 主催者が入金を手で記録できる", async ({ browser, page }) => {
  await acceptedGuest(browser, page, "現金花子");
  await page.goto(`/events/${eventId}/invitations`);
  const panel = await openInvitation(page, "現金花子");
  await panel.getByRole("button", { name: "入金を記録（振込など）" }).click();
  await panel.getByRole("button", { name: "記録する", exact: true }).click();
  await expectToast(page, "入金を記録しました");
  await expectReceipts(page, "現金花子", 1);
});

test("D6: 受付の決済 QR で支払うと、受付の画面が受領済みになる", async ({
  browser,
  page,
}) => {
  await acceptedGuest(browser, page, "当日四郎");
  await changeEventStatus(page, eventId, "開催を始める");
  await page.goto(`/events/${eventId}/reception`);
  await page.getByLabel("名前で探す（QR を出せない人）").fill("当日四郎");
  await page.getByRole("button", { name: /当日四郎/ }).click();
  const panel = page.getByRole("complementary", { name: "招待" });
  await panel.getByRole("button", { name: "決済 QR を出す" }).click();
  await expect(
    page.getByRole("img", { name: "お支払い用の QR コード" }),
  ).toBeVisible();

  const context = await newGuestContext(browser);
  const guest = await context.newPage();
  await payWithoutReturning(guest.request, await latestPayUrl(guest.request));
  await context.close();
  await expect(panel.getByRole("region", { name: "お支払い" })).toContainText(
    "受領済み",
    { timeout: 15_000 },
  );
});
