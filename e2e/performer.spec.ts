import { expect, type Page, test } from "@playwright/test";
import {
  changeEventStatus,
  createEvent,
  expectToast,
  invitePerformer,
  newGuestContext,
  newPerformerContext,
  ORGANIZER_STATE,
} from "./helpers/app";

// B. 出演者フロー

test.use({ storageState: ORGANIZER_STATE });
test.describe.configure({ mode: "serial" });

const run = Date.now().toString(36);
const EVENT_NAME = `出演者フロー検証 ${run}`;
let eventId: string;
let joinPath: string;

test("B1: 出演者招待リンクを発行できる", async ({ page }) => {
  eventId = await createEvent(page, { name: EVENT_NAME, seats: 5 });
  await changeEventStatus(page, eventId, "公開する");
  joinPath = await invitePerformer(page, eventId, "山田花子");
  expect(joinPath).toMatch(/^\/join\//);
});

test("B2: 招待リンクから出演者として参加できる", async ({ browser }) => {
  const context = await newPerformerContext(browser);
  const page = await context.newPage();
  await page.goto(joinPath);
  await page.getByLabel("表示名").fill("山田花子");
  await page.getByRole("button", { name: "参加する", exact: true }).click();
  await page.waitForURL(new RegExp(`/events/${eventId}`));
  await expect(page.getByRole("heading", { name: EVENT_NAME })).toBeVisible();
  await context.close();
});

test("B3: 使用済みトークンは第三者に使えない", async ({ browser }) => {
  const context = await newGuestContext(browser);
  // browser.newContext は test.use の storageState（主催者）を引き継ぐ。
  // 主催者はメンバーなのでホームへ移されるため、未ログインの第三者にする
  await context.clearCookies();
  const page = await context.newPage();
  await page.goto(joinPath);
  await expect(
    page.getByRole("heading", { name: "この招待リンクはすでに使われています" }),
  ).toBeVisible();
  await context.close();
});

test("B3b: 使用済みリンクをすでにメンバーの人が開くとイベントへ移る", async ({
  page,
}) => {
  // 主催者はこのイベントのメンバー。他人が使ったリンクでもエラーにせずホームへ
  await page.goto(joinPath);
  await page.waitForURL(new RegExp(`/events/${eventId}`));
  await expect(page.getByRole("heading", { name: EVENT_NAME })).toBeVisible();
});

test("B4: 演目を追加できる（?edit=new のパネル）", async ({ page }) => {
  await page.goto(`/events/${eventId}/program`);
  await page.getByRole("button", { name: "演目を追加" }).first().click();
  await expect(page).toHaveURL(/edit=new/);
  const panel = page.getByRole("dialog", { name: "演目を追加" });
  await panel.getByLabel("1 曲目の曲名").fill("ノクターン 第2番");
  await panel.getByLabel("1 曲目の作曲者").fill("ショパン");
  // 出演者を選ばずに保存すると、欄のそばに理由が出て入力は残る
  await panel.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    panel.getByText("演奏には出演者を 1 人以上選んでください。"),
  ).toBeVisible();
  await expect(panel.getByLabel("1 曲目の曲名")).toHaveValue(
    "ノクターン 第2番",
  );
  await panel.getByRole("button", { name: "山田花子" }).click();
  await panel.getByRole("button", { name: "保存", exact: true }).click();
  await expectToast(page, "演目を追加しました");
  await expect(panel).toHaveCount(0);
  await expect(programTitle(page, "ノクターン 第2番")).toBeVisible();
});

test("B5: 出演者の行に担当演目数が出て、演目のある人は外せない理由が先に出る", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/performers`);
  await expect(
    page.getByRole("link", { name: "山田花子さんの演目 1 件" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "山田花子さんの操作" }).click();
  await expect(
    page.getByRole("menuitem", { name: "出演者から外す" }),
  ).toBeDisabled();
  await expect(
    page.getByText("演目に割り当てられているため外せません"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
});

test("B6: 演目の削除は確認なしで、トーストで取り消せる（K1）", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/program`);
  await programTitle(page, "ノクターン 第2番").click();
  const panel = page.getByRole("dialog", { name: "演目の編集" });
  await panel.getByRole("button", { name: "この演目を削除" }).click();
  await expect(panel).toHaveCount(0);
  await expect(programTitle(page, "ノクターン 第2番")).toHaveCount(0);
  // 取り消すと削除は送られず、行が戻る
  await page.getByRole("button", { name: "取り消す" }).click();
  await expect(programTitle(page, "ノクターン 第2番")).toBeVisible();
  await page.reload();
  await expect(programTitle(page, "ノクターン 第2番")).toBeVisible();

  // 取り消さずにほかのタブへ移ると、その時点で削除が送られる
  await programTitle(page, "ノクターン 第2番").click();
  await page
    .getByRole("dialog", { name: "演目の編集" })
    .getByRole("button", { name: "この演目を削除" })
    .click();
  await page
    .getByRole("navigation", { name: "発表会のメニュー" })
    .getByRole("link", { name: /^出演者/ })
    .click();
  await page.waitForURL(new RegExp(`/events/${eventId}/performers`));
  await expect
    .poll(async () => {
      await page.goto(`/events/${eventId}/program`);
      return programTitle(page, "ノクターン 第2番").count();
    })
    .toBe(0);
});

// プログラムの一覧の中の曲名。モバイル用と PC 用の 2 つの表示があるため、見えている方だけを拾う
function programTitle(page: Page, title: string) {
  return page
    .getByRole("list", { name: "プログラム（当日の順）" })
    .getByText(title)
    .locator("visible=true");
}
