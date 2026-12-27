import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "./alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/** メニューのキーボード操作、読み上げ用の属性、位置。見た目は各画面が持つ */
const meta = {
  title: "UI/DropdownMenu",
  parameters: { vrt: { skip: true } },
  beforeEach: () => {
    onSelect.mockClear();
    onLink.mockClear();
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const onSelect = fn();
const onLink = fn();

const closed = () =>
  waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

export const Keyboard: Story = {
  render: () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button">操作</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => onSelect("alpha")}>
          Alpha
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled
          aria-describedby="reason"
          onSelect={() => onSelect("blocked")}
        >
          Blocked
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onSelect("beta")}>
          Beta
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href="#bento" onClick={onLink}>
            Bento
          </a>
        </DropdownMenuItem>
        <p id="reason">使えない理由</p>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
  play: async () => {
    // 項目のリンクで story の画面が移らないよう、部品が処理し終えたあとで止める
    const stay = (event: MouseEvent) => {
      if (event.target instanceof HTMLAnchorElement) event.preventDefault();
    };
    window.addEventListener("click", stay);
    const trigger = screen.getByRole("button", { name: "操作" });
    const item = (name: string) => screen.getByRole("menuitem", { name });
    await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menu", { name: "操作" });
    await waitFor(() => expect(item("Alpha")).toHaveFocus());
    await expect(screen.getByRole("separator")).toBeInTheDocument();
    await expect(item("Blocked")).toHaveAttribute("aria-disabled", "true");
    await expect(item("Blocked")).toHaveAccessibleDescription("使えない理由");

    // 使えない項目は飛ばす。端では止まる
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(item("Beta")).toHaveFocus());
    await userEvent.keyboard("{End}");
    await waitFor(() => expect(item("Bento")).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await expect(item("Bento")).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(item("Alpha")).toHaveFocus());
    // 続けて打った文字の先頭一致
    await userEvent.keyboard("ben");
    await waitFor(() => expect(item("Bento")).toHaveFocus());

    await userEvent.keyboard("{Enter}");
    await expect(onLink).toHaveBeenCalledOnce();
    window.removeEventListener("click", stay);
    await closed();
    await waitFor(() => expect(trigger).toHaveFocus());

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(item("Alpha")).toHaveFocus());
    await userEvent.keyboard(" ");
    await expect(onSelect.mock.calls).toEqual([["alpha"]]);
    await closed();

    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menu");
    await userEvent.keyboard("{Escape}");
    await closed();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** 閉じるアニメーションの間に開き直しても、フォーカスはメニューに入る */
export const ReopensWhileClosing: Story = {
  render: Keyboard.render,
  play: async () => {
    const trigger = screen.getByRole("button", { name: "操作" });
    const alpha = () => screen.getByRole("menuitem", { name: "Alpha" });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(alpha()).toHaveFocus());
    const menu = screen.getByRole("menu");

    await userEvent.keyboard("{Escape}{ArrowDown}");
    // 閉じきる前に開き直せている（同じ要素が残っている）
    await expect(screen.getByRole("menu")).toBe(menu);
    await waitFor(() => expect(alpha()).toHaveFocus());

    await userEvent.keyboard("{Escape}");
    await closed();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const Pointer: Story = {
  render: Keyboard.render,
  play: async () => {
    const trigger = screen.getByRole("button", { name: "操作" });
    await userEvent.click(trigger);
    await screen.findByRole("menu");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Blocked" }),
      // 使えない項目は pointer-events: none
      { pointerEventsCheck: 0 },
    );
    await expect(onSelect).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("menu")).toBeVisible());
    await userEvent.click(screen.getByRole("menuitem", { name: "Beta" }));
    await expect(onSelect.mock.calls).toEqual([["beta"]]);
    await closed();

    await userEvent.click(trigger);
    await screen.findByRole("menu");
    const outside = document.elementFromPoint(
      window.innerWidth - 2,
      window.innerHeight - 2,
    );
    if (!outside) throw new Error("外側の要素が見つかりません");
    await userEvent.click(outside, { pointerEventsCheck: 0 });
    await closed();
  },
};

export const Radio: Story = {
  render: function Render() {
    const [value, setValue] = useState("");
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">絞り込み</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value={value} onValueChange={setValue}>
            <DropdownMenuRadioItem value="">全員</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="a">佐藤</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  },
  play: async () => {
    const trigger = screen.getByRole("button", { name: "絞り込み" });
    const option = (name: string) =>
      screen.getByRole("menuitemradio", { name });
    await userEvent.click(trigger);
    await screen.findByRole("menu");
    await expect(option("全員")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(option("佐藤"));
    await closed();
    await userEvent.click(trigger);
    await screen.findByRole("menu");
    await expect(option("全員")).toHaveAttribute("aria-checked", "false");
    await expect(option("佐藤")).toHaveAttribute("aria-checked", "true");
  },
};

/** 項目から確認を開いたとき、メニューがフォーカスを取り返さない */
export const OpensDialog: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button">操作</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setOpen(true)}>
              外す
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog open={open} onOpenChange={setOpen}>
          <AlertDialogContent>
            <AlertDialogTitle>外しますか</AlertDialogTitle>
            <AlertDialogDescription>説明</AlertDialogDescription>
            <AlertDialogCancel>やめる</AlertDialogCancel>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  },
  play: async () => {
    const trigger = screen.getByRole("button", { name: "操作" });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "外す" })).toHaveFocus(),
    );
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("alertdialog");
    await closed();
    const cancel = screen.getByRole("button", { name: "やめる" });
    await waitFor(() => expect(cancel).toHaveFocus());
    await userEvent.click(cancel);
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const StaysInViewport: Story = {
  parameters: { layout: "fullscreen" },
  render: () => (
    <div style={{ position: "fixed", right: 0, bottom: 0 }}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">端</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem>
            とても長い項目の名前をここに書いておく
          </DropdownMenuItem>
          <DropdownMenuItem>二つ目</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ),
  play: async () => {
    await userEvent.click(screen.getByRole("button", { name: "端" }));
    const menu = await screen.findByRole("menu");
    await waitFor(() => {
      const rect = menu.getBoundingClientRect();
      return expect(
        rect.width > 0 &&
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= window.innerWidth &&
          rect.bottom <= window.innerHeight,
      ).toBe(true);
    });
  },
};
