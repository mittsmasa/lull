import { expect, type Page, test } from "@playwright/test";
import { createEvent, ORGANIZER_STATE } from "./helpers/app";

// 部品の操作のうち、本物のキー入力とポインタが要るもの。
// 擬似的なイベントで足りるものは src/components/ui/*.stories.tsx が持つ
test.use({ storageState: ORGANIZER_STATE });
test.describe.configure({ mode: "serial" });

let eventId: string;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: ORGANIZER_STATE });
  eventId = await createEvent(page, { name: "E2E キー操作の会" });
  await page.close();
});

const focusIsInside = (page: Page, role: "dialog" | "alertdialog") =>
  page.evaluate(
    (name) =>
      document.activeElement?.closest(
        name === "dialog"
          ? 'dialog:not([role="alertdialog"]), [role="dialog"]'
          : '[role="alertdialog"]',
      ) !== null,
    role,
  );

test("K1: パネルの外に Tab で出ず、Esc を続けても書きかけの確認が残る", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/program?edit=new`);
  const panel = page.getByRole("dialog", { name: "演目を追加" });
  await expect(panel).toBeVisible();
  await panel.getByLabel("1 曲目の曲名").fill("書きかけ");
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press("Tab");
    // ブラウザの枠に出ている間は body になる。背面の画面にさえ移らなければよい
    const outside = await page.evaluate(() => {
      const el = document.activeElement;
      return (
        el !== document.body &&
        el?.closest('dialog, [role="dialog"], [data-radix-focus-guard]') ===
          null
      );
    });
    expect(outside).toBe(false);
  }
  await panel.getByLabel("1 曲目の曲名").focus();
  const confirm = page.getByRole("alertdialog", { name: "入力内容の破棄" });
  await page.keyboard.press("Escape");
  await expect(confirm).toBeVisible();
  expect(await focusIsInside(page, "alertdialog")).toBe(true);
  // 確認は Esc で閉じ、パネルと入力は残る。何度くり返しても同じ
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(panel.getByLabel("1 曲目の曲名")).toHaveValue("書きかけ");
    await page.keyboard.press("Escape");
    await expect(confirm).toBeVisible();
  }
  await confirm.getByRole("button", { name: "破棄して閉じる" }).click();
  await expect(panel).toHaveCount(0);
});

test("K2: 確認を Esc で閉じると、開いたボタンにフォーカスが戻る", async ({
  page,
}) => {
  await page.goto(`/events/${eventId}/settings`);
  const trigger = page.getByRole("button", { name: "発表会を削除" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "発表会を削除する" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("K3: メニューをキーボードだけで開き、選んで移動できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/events/${eventId}`);
  const trigger = page.getByRole("button", { name: "メニュー" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("menuitem", { name: "イベント一覧へ" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "設定" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("menuitem", { name: "イベント一覧へ" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "設定" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.waitForURL(`**/events/${eventId}/settings`);
});

test("K4: つまみを引いて並べ替えると、開き直しても順番が残る", async ({
  page,
}) => {
  for (const title of ["一つ目", "二つ目", "三つ目"]) {
    await page.goto(`/events/${eventId}/program?edit=new`);
    const panel = page.getByRole("dialog", { name: "演目を追加" });
    await panel.getByText("あいさつ", { exact: true }).click();
    await panel.getByRole("textbox").first().fill(title);
    await panel.getByRole("button", { name: "保存", exact: true }).click();
    await expect(panel).toHaveCount(0);
  }
  const handles = page.getByRole("button", { name: /を並べ替える/ });
  const order = () =>
    handles.evaluateAll((all) =>
      all.map((el) => el.getAttribute("aria-label")?.slice(1, 4)),
    );
  await expect.poll(order).toEqual(["一つ目", "二つ目", "三つ目"]);
  const from = await handles.nth(0).boundingBox();
  const to = await handles.nth(2).boundingBox();
  if (!from || !to) throw new Error("つまみの位置が取れません");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 20,
  });
  await expect.poll(order).toEqual(["二つ目", "三つ目", "一つ目"]);
  await page.mouse.up();
  await expect(page.getByText("並びを保存しました")).toBeVisible();
  await page.reload();
  await expect.poll(order).toEqual(["二つ目", "三つ目", "一つ目"]);
});
