import { expect, test } from "@playwright/test";
import {
  changeEventStatus,
  closeInvitation,
  createEvent,
  expectInvitationSummary,
  expectToast,
  invitationRow,
  inviteGuest,
  newGuestContext,
  ORGANIZER_STATE,
  openInvitation,
  respondAsGuest,
  runInvitationAction,
} from "./helpers/app";

// F2. 招待の無効化・代理変更

test.use({ storageState: ORGANIZER_STATE });
test.describe.configure({ mode: "serial" });

const run = Date.now().toString(36);
const EVENT_NAME = `招待管理検証 ${run}`;
let eventId: string;
let acceptedPath: string;

test("準備: 出席済みゲストと回答待ち招待を作る", async ({ browser, page }) => {
  eventId = await createEvent(page, { name: EVENT_NAME, seats: 1 });
  await changeEventStatus(page, eventId, "公開する");
  acceptedPath = await inviteGuest(page, eventId, "青木花");
  await inviteGuest(page, eventId, "回答待ちさん");

  const context = await newGuestContext(browser);
  const guestPage = await context.newPage();
  await respondAsGuest(guestPage, acceptedPath, {
    name: "青木花",
    email: "aoki@example.com",
    attendance: "accept",
  });
  await context.close();
});

test("F2-1: 代理で欠席に変更 → 出席に戻す", async ({ page }) => {
  await page.goto(`/events/${eventId}/invitations`);
  await expectInvitationSummary(page, "残り 0 席");

  await runInvitationAction(page, "青木花", "欠席に変更（代理）", "欠席に変更");
  await expectToast(page, "欠席に変更しました");
  await expectInvitationSummary(page, "残り 1 席");

  await runInvitationAction(page, "青木花", "出席に変更（代理）", "出席に変更");
  await expectToast(page, "出席に変更しました");
  await expectInvitationSummary(page, "残り 0 席");
});

test("F2-2: 未回答の招待には代理変更が出ない", async ({ page }) => {
  await page.goto(`/events/${eventId}/invitations`);
  const panel = await openInvitation(page, "回答待ちさん");
  await expect(
    panel.getByRole("button", { name: "出席に変更（代理）" }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "欠席に変更（代理）" }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "無効にする", exact: true }),
  ).toBeVisible();
  await closeInvitation(page);
});

test("F2-3: 出席済み招待の無効化で座席が解放される", async ({
  browser,
  page,
}) => {
  await page.goto(`/events/${eventId}/invitations`);
  await runInvitationAction(page, "青木花", "無効にする", "無効にする");
  await expectToast(page, "招待を無効にしました");
  await expect(
    invitationRow(page, "青木花").getByText("無効", { exact: true }),
  ).toBeVisible();
  await expectInvitationSummary(page, "残り 1 席");

  // 無効化済みリンクはゲストから見ると無効
  const context = await newGuestContext(browser);
  const guestPage = await context.newPage();
  await guestPage.goto(acceptedPath);
  await expect(
    guestPage.getByRole("heading", { name: "この招待リンクは無効です" }),
  ).toBeVisible();
  await context.close();
});

test("F2-4: 未回答の招待も無効にでき、無効の招待は一覧から削除できる", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/invitations`);
  await runInvitationAction(page, "回答待ちさん", "無効にする", "無効にする");
  await expectToast(page, "招待を無効にしました");
  const row = invitationRow(page, "回答待ちさん");
  await expect(row.getByText("無効", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "削除", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "削除", exact: true })
    .click();
  await expectToast(page, "招待を削除しました");
  await expect(invitationRow(page, "回答待ちさん")).toHaveCount(0);
});

test("F2-5: 絞り込みと名前検索は URL に残る", async ({ page }) => {
  await page.goto(`/events/${eventId}/invitations?filter=declined`);
  await expect(
    page.getByRole("button", { name: /^欠席/, pressed: true }),
  ).toBeVisible();
  await expect(invitationRow(page, "青木花")).toHaveCount(0);

  await page.getByRole("button", { name: /^すべて/ }).click();
  await page
    .getByRole("searchbox", { name: "名前・メールで探す" })
    .fill("あおき");
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByText("該当する招待はありません。")).toBeVisible();
  // 条件を外すと、一覧だけでなく検索欄も空に戻る
  await page.getByRole("button", { name: "条件を外す" }).click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(
    page.getByRole("searchbox", { name: "名前・メールで探す" }),
  ).toHaveValue("");
  await page
    .getByRole("searchbox", { name: "名前・メールで探す" })
    .fill("青木");
  await expect(invitationRow(page, "青木花")).toHaveCount(1);
});
