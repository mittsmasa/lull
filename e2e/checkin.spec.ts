import { expect, test } from "@playwright/test";
import {
  changeEventStatus,
  createEvent,
  expectToast,
  inviteGuest,
  newGuestContext,
  ORGANIZER_STATE,
  respondAsGuest,
} from "./helpers/app";

// E. 当日フロー（チェックイン）

test.use({ storageState: ORGANIZER_STATE });
test.describe.configure({ mode: "serial" });

const run = Date.now().toString(36);
const EVENT_NAME = `当日フロー検証 ${run}`;
let eventId: string;
let guestPath: string;

test("E1: 開催を開始できる", async ({ browser, page }) => {
  eventId = await createEvent(page, {
    name: EVENT_NAME,
    seats: "unlimited",
  });
  await changeEventStatus(page, eventId, "公開する");
  guestPath = await inviteGuest(page, eventId, "田中一");

  const context = await newGuestContext(browser);
  const guestPage = await context.newPage();
  await respondAsGuest(guestPage, guestPath, {
    name: "田中一",
    email: "tanaka@example.com",
    attendance: "accept",
    companions: ["田中二"],
  });
  await context.close();

  await changeEventStatus(page, eventId, "開催を始める");
  await page.goto(`/events/${eventId}`);
  await expect(page.getByText("開催中").first()).toBeVisible();
});

test("E2+E3: 部分記録・トーストから取り消し・残りをまとめて記録", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/reception`);
  // PC の受付: カメラの下の欄から名前で探す
  await page.getByLabel("名前で探す（QR を出せない人）").fill("田中");
  await page.getByRole("button", { name: /田中一 ほか 1 名/ }).click();

  const panel = page.getByRole("complementary", { name: "招待" });
  // 本人だけ記録（部分来場）。確認は出さず、直後のトーストで取り消せる
  await panel.getByRole("button", { name: "田中一の来場を記録" }).click();
  await expectToast(page, "田中一さんの来場を記録しました");
  await expect(
    panel.getByRole("button", { name: "田中一の来場の記録を取り消す" }),
  ).toBeVisible();

  // E3: トーストの「取り消す」で未記録に戻る
  await page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "田中一さんの来場を記録しました" })
    .getByRole("button", { name: "取り消す" })
    .click();
  await expectToast(page, "来場の記録を取り消しました");
  for (const name of ["田中一", "田中二"]) {
    await expect(
      panel.getByRole("button", { name: `${name}の来場を記録` }),
    ).toBeVisible();
  }

  // 残りをまとめて記録
  await panel.getByRole("button", { name: "残り 2 名の来場を記録" }).click();
  await expectToast(page, "田中一さんほか 1 名の来場を記録しました");
  await expect(
    panel.getByRole("button", { name: /の来場の記録を取り消す$/ }),
  ).toHaveCount(2);
  await expect(
    page.getByRole("status", { name: "来場 2 / 2 名" }),
  ).toBeVisible();
});

test("E4: ゲスト側に受付状況が表示される", async ({ browser }) => {
  const context = await newGuestContext(browser);
  const guestPage = await context.newPage();
  await guestPage.goto(guestPath);
  const records = guestPage.getByRole("list", { name: "受付の記録" });
  await expect(records.getByText(/受付済み/)).toHaveCount(2);
  // ongoing 中は回答変更不可
  await expect(
    guestPage.getByText(/回答の変更期間は終わりました/),
  ).toBeVisible();
  await expect(guestPage.getByRole("link", { name: "変更する" })).toHaveCount(
    0,
  );
  await context.close();
});

test("E5: 終了後はゲストページが読み取り専用になる", async ({
  browser,
  page,
}) => {
  await changeEventStatus(page, eventId, "終了する");

  const context = await newGuestContext(browser);
  const guestPage = await context.newPage();
  await guestPage.goto(guestPath);
  await expect(
    guestPage.getByText(/ご来場ありがとうございました/),
  ).toBeVisible();
  await expect(
    guestPage.getByRole("region", { name: "あなたの記録" }),
  ).toContainText("田中二");
  await expect(guestPage.getByRole("link", { name: "変更する" })).toHaveCount(
    0,
  );
  await context.close();
});
