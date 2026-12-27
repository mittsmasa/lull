import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { Button } from "./button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./dialog";
import {
  ResponsiveModal,
  ResponsiveModalClose,
  ResponsiveModalContent,
  ResponsiveModalTitle,
  ResponsiveModalTrigger,
} from "./responsive-modal";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./sheet";

/**
 * Dialog・Sheet・AlertDialog の開閉、フォーカス、閉じる要求。
 * Tab の閉じ込めとブラウザ自身の Esc の処理は、本物のキー入力が要るので
 * e2e/keyboard.spec.ts が持つ
 */
const meta = {
  title: "UI/Modal",
  parameters: { vrt: { skip: true } },
  beforeEach: () => {
    onOpenChange.mockClear();
    onAction.mockClear();
  },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const onOpenChange = fn();
const onAction = fn();

const gone = (role: "dialog" | "alertdialog") =>
  waitFor(() => expect(screen.queryByRole(role)).not.toBeInTheDocument());

/** 画面の左上の端。モーダルの外側にあたる */
const pressOutside = async () => {
  const target = document.elementFromPoint(2, 2);
  if (!target) throw new Error("外側の要素が見つかりません");
  await userEvent.click(target);
};

export const DialogOpensAndCloses: Story = {
  render: () => (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button>開く</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>題名</DialogTitle>
        <DialogDescription>説明の文</DialogDescription>
        <input aria-label="最初の欄" />
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    const trigger = screen.getByRole("button", { name: "開く" });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "題名" });
    await expect(dialog).toHaveAccessibleDescription("説明の文");
    await waitFor(() =>
      expect(screen.getByLabelText("最初の欄")).toHaveFocus(),
    );

    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await gone("dialog");
    await waitFor(() => expect(trigger).toHaveFocus());

    await userEvent.click(trigger);
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await gone("dialog");

    await userEvent.click(trigger);
    await screen.findByRole("dialog");
    await pressOutside();
    await gone("dialog");
    await expect(onOpenChange.mock.calls.map(([open]) => open)).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
  },
};

/** 閉じるかどうかは呼び出し側が決める。断られたら開いたまま */
export const RefusedCloseStaysOpen: Story = {
  render: () => (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetTitle>編集</SheetTitle>
        <SheetDescription>説明</SheetDescription>
        <input aria-label="欄" />
      </SheetContent>
    </Sheet>
  ),
  play: async () => {
    const dialog = await screen.findByRole("dialog", { name: "編集" });
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Escape}");
    await expect(onOpenChange.mock.calls).toEqual([[false], [false]]);
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

/** URL で開く画面は open のまま外される。そのときもスクロールを戻す */
export const UnmountRestores: Story = {
  render: function Render() {
    const [shown, setShown] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setShown(true)}>
          開く
        </button>
        {shown && (
          <Sheet open>
            <SheetContent showCloseButton={false}>
              <SheetTitle>編集</SheetTitle>
              <SheetDescription>説明</SheetDescription>
              <button type="button" onClick={() => setShown(false)}>
                外す
              </button>
            </SheetContent>
          </Sheet>
        )}
      </>
    );
  },
  play: async () => {
    const trigger = screen.getByRole("button", { name: "開く" });
    const locked = () =>
      [document.documentElement, document.body].some(
        (el) => getComputedStyle(el).overflowY === "hidden",
      );
    await userEvent.click(trigger);
    await screen.findByRole("dialog");
    await waitFor(() => expect(locked()).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "外す" }));
    await gone("dialog");
    await expect(locked()).toBe(false);
  },
};

const Confirm = ({ keepOpen = false }: { keepOpen?: boolean }) => (
  <AlertDialog onOpenChange={onOpenChange}>
    <AlertDialogTrigger asChild>
      <Button>消す</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogTitle>確認</AlertDialogTitle>
      <AlertDialogDescription>戻せません</AlertDialogDescription>
      <AlertDialogFooter>
        <AlertDialogCancel>やめる</AlertDialogCancel>
        <AlertDialogAction
          onClick={(event) => {
            onAction();
            if (keepOpen) event.preventDefault();
          }}
        >
          実行
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

export const AlertDialogChoices: Story = {
  render: () => <Confirm />,
  play: async () => {
    const trigger = screen.getByRole("button", { name: "消す" });
    await userEvent.click(trigger);
    const dialog = await screen.findByRole("alertdialog", { name: "確認" });
    await expect(dialog).toHaveAccessibleDescription("戻せません");
    // 誤って実行しないよう、最初のフォーカスはキャンセルに置く
    const cancel = screen.getByRole("button", { name: "やめる" });
    await waitFor(() => expect(cancel).toHaveFocus());

    onOpenChange.mockClear();
    await pressOutside();
    await waitFor(() => expect(dialog).toBeVisible());
    await expect(onOpenChange).not.toHaveBeenCalled();

    await userEvent.click(cancel);
    await expect(onOpenChange.mock.calls).toEqual([[false]]);
    await gone("alertdialog");

    await userEvent.click(trigger);
    await screen.findByRole("alertdialog");
    onOpenChange.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "実行" }));
    await expect(onOpenChange.mock.calls).toEqual([[false]]);
    await expect(onAction.mock.invocationCallOrder[0]).toBeLessThan(
      onOpenChange.mock.invocationCallOrder[0],
    );
    await gone("alertdialog");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const PreventedActionStaysOpen: Story = {
  render: () => <Confirm keepOpen />,
  play: async () => {
    await userEvent.click(screen.getByRole("button", { name: "消す" }));
    const dialog = await screen.findByRole("alertdialog");
    onOpenChange.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "実行" }));
    await expect(onAction).toHaveBeenCalledOnce();
    await expect(onOpenChange).not.toHaveBeenCalled();
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

export const ResponsiveModalCloses: Story = {
  render: () => (
    <ResponsiveModal onOpenChange={onOpenChange}>
      <ResponsiveModalTrigger asChild>
        <Button>招く</Button>
      </ResponsiveModalTrigger>
      <ResponsiveModalContent aria-describedby={undefined}>
        <ResponsiveModalTitle asChild>
          <h2>招待</h2>
        </ResponsiveModalTitle>
        <input aria-label="名前" />
        <ResponsiveModalClose asChild>
          <Button variant="quiet">キャンセル</Button>
        </ResponsiveModalClose>
      </ResponsiveModalContent>
    </ResponsiveModal>
  ),
  play: async () => {
    const trigger = screen.getByRole("button", { name: "招く" });
    await userEvent.click(trigger);
    await screen.findByRole("dialog", { name: "招待" });
    await expect(
      screen.getByRole("heading", { level: 2, name: "招待" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    await gone("dialog");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
