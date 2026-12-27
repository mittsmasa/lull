"use client";

import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import type * as React from "react";
import { createPortal } from "react-dom";
import { Slot } from "@/components/ui/slot";
import { raiseToaster } from "@/components/ui/sonner";
import type { Unstyled } from "@/components/ui/types";
import { useControllableState } from "@/hooks/use-controllable-state";
import { useMounted } from "@/hooks/use-mounted";
import { usePresence } from "@/hooks/use-presence";
import { lockScroll } from "@/lib/scroll-lock";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * Dialog・AlertDialog・Sheet の土台。ブラウザ標準の <dialog> を showModal() で開き、
 * 背面の操作止め、Tab の閉じ込め、重なりの順はブラウザに任せる。
 * 閉じる要求は onOpenChange(false) で知らせるだけで、閉じるかは呼び出し側が決める
 */
type ModalContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  id: string;
  triggerRef: React.RefObject<HTMLElement | null>;
};

const ModalContext = createContext<ModalContextValue | null>(null);

function useModal(): ModalContextValue {
  const context = useContext(ModalContext);
  if (!context) throw new Error("モーダルの部品は Root の中に置く");
  return context;
}

export type ModalRootProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
};

export function ModalRoot({
  open: openProp,
  onOpenChange,
  children,
}: ModalRootProps) {
  const [open, setOpen] = useControllableState({
    value: openProp,
    defaultValue: false,
    onChange: onOpenChange,
  });
  const id = useId();
  const triggerRef = useRef<HTMLElement>(null);
  return (
    <ModalContext value={{ open, setOpen, id, triggerRef }}>
      {children}
    </ModalContext>
  );
}

export type ModalButtonProps = Omit<
  Unstyled<React.ComponentProps<"button">>,
  "type" | "ref"
> & {
  /** 子の button を使う。見た目も子が決める */
  asChild?: boolean;
};

export function ModalTrigger({
  asChild = false,
  onClick,
  ...props
}: ModalButtonProps) {
  const { open, setOpen, id, triggerRef } = useModal();
  const shared = {
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    "aria-controls": open ? id : undefined,
    "data-state": open ? "open" : "closed",
    ...props,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(event);
      if (!event.defaultPrevented) setOpen(true);
    },
  } as const;
  const setTrigger = (node: HTMLElement | null) => {
    triggerRef.current = node;
  };
  return asChild ? (
    <Slot ref={setTrigger} {...(shared as React.ComponentProps<typeof Slot>)} />
  ) : (
    <button ref={setTrigger} type="button" {...shared} />
  );
}

/** 押されたら閉じる要求を出す onClick を作る。呼び出し側が preventDefault すれば閉じない */
export function useModalCloseClick(
  onClick?: React.MouseEventHandler<HTMLButtonElement>,
) {
  const { setOpen } = useModal();
  return (event: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented) setOpen(false);
  };
}

export function ModalClose({
  asChild = false,
  onClick,
  ...props
}: ModalButtonProps) {
  const shared = { ...props, onClick: useModalCloseClick(onClick) };
  return asChild ? (
    <Slot {...(shared as React.ComponentProps<typeof Slot>)} />
  ) : (
    <button type="button" {...shared} />
  );
}

export type ModalTextProps = Unstyled<React.HTMLAttributes<HTMLElement>> & {
  /** 子の要素を使う。見た目も子が決める */
  asChild?: boolean;
};
type StyledTextProps = ModalTextProps & { css: SystemStyleObject };

export function ModalTitle({
  asChild = false,
  css: cssProp,
  ...props
}: StyledTextProps) {
  const id = `${useModal().id}-title`;
  return asChild ? (
    <Slot id={id} {...props} />
  ) : (
    <h2 id={id} className={css(cssProp)} {...props} />
  );
}

export function ModalDescription({
  asChild = false,
  css: cssProp,
  ...props
}: StyledTextProps) {
  const id = `${useModal().id}-description`;
  return asChild ? (
    <Slot id={id} {...props} />
  ) : (
    <p id={id} className={css(cssProp)} {...props} />
  );
}

/** 開いたとき、最初の操作できる要素の代わりにフォーカスする要素に付ける */
export const initialFocusProps = { "data-modal-initial-focus": "" } as const;

export type ModalContentProps = Omit<
  Unstyled<React.ComponentProps<"dialog">>,
  "open" | "ref" | "role"
>;

export function ModalContent(
  props: ModalContentProps & {
    css: SystemStyleObject;
    /** data-slot の前半（dialog / sheet / alert-dialog） */
    slot: string;
    role?: "alertdialog";
    /** "self" はダイアログ自身。"first" は initialFocusProps、無ければ最初の操作できる要素 */
    initialFocus?: "first" | "self";
    /** 外側を押したら閉じる要求を出す */
    dismissible?: boolean;
  },
) {
  const { open } = useModal();
  const overlayRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const present = usePresence(open, [overlayRef, contentRef]);
  const mounted = useMounted();
  if (!mounted || !present) return null;
  return createPortal(
    <ModalDialog {...props} overlayRef={overlayRef} contentRef={contentRef} />,
    document.body,
  );
}

function ModalDialog({
  slot,
  initialFocus = "first",
  dismissible = true,
  overlayRef,
  contentRef,
  css: cssProp,
  children,
  ...props
}: React.ComponentProps<typeof ModalContent> & {
  overlayRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { open, setOpen, id, triggerRef } = useModal();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // 開いている間に張った listener から、いまの値を読む
  const latest = useRef({ open, setOpen, dismissible });
  useLayoutEffect(() => {
    latest.current = { open, setOpen, dismissible };
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const show = () => {
      dialog.showModal();
      raiseToaster();
    };
    const requestClose = () => {
      if (latest.current.open) latest.current.setOpen(false);
    };
    show();
    const target =
      initialFocus === "self"
        ? dialog
        : dialog.querySelector<HTMLElement>("[data-modal-initial-focus]");
    target?.focus({ preventScroll: true });
    // 最初が入力欄なら、すぐ書き換えられるように中身を選んでおく
    if (document.activeElement instanceof HTMLInputElement) {
      document.activeElement.select();
    }
    const unlock = lockScroll();

    const listeners = new AbortController();
    const { signal } = listeners;
    // cancel を止めるだけでは、Chrome は続けて押した Esc で閉じる。キー入力の側で止める
    dialog.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (event.isComposing) return;
        event.preventDefault();
        requestClose();
      },
      { signal },
    );
    // Android の戻る操作など、キー以外の閉じる要求
    dialog.addEventListener(
      "cancel",
      (event) => {
        if (event.target !== dialog) return;
        event.preventDefault();
        requestClose();
      },
      { signal },
    );
    dialog.addEventListener(
      "close",
      (event) => {
        if (event.target === dialog && latest.current.open) show();
      },
      { signal },
    );
    dialog.addEventListener(
      "click",
      (event) => {
        if (event.target === overlayRef.current && latest.current.dismissible) {
          requestClose();
        }
      },
      { signal },
    );
    return () => {
      listeners.abort();
      unlock();
      // 開く前の要素へフォーカスを戻すのはブラウザ。Safari は押したボタンに
      // フォーカスしないので、開いたボタンが分かっていれば自分で戻す
      dialog.close();
      triggerRef.current?.focus({ preventScroll: true });
    };
  }, [initialFocus, overlayRef, triggerRef]);

  const state = open ? "open" : "closed";
  return (
    <dialog
      ref={dialogRef}
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      data-state={state}
      {...props}
      className={css({
        position: "fixed",
        inset: "0",
        m: "0",
        size: "full",
        maxH: "none",
        maxW: "none",
        overflow: "visible",
        borderWidth: "0",
        bg: "transparent",
        p: "0",
        color: "ink",
        outline: "none",
        _backdrop: { bg: "transparent" },
      })}
    >
      <div
        ref={overlayRef}
        data-slot={`${slot}-overlay`}
        data-state={state}
        className={css({
          position: "fixed",
          inset: "0",
          zIndex: "50",
          bg: "ink/40",
          _closed: { animation: "fadeOut 150ms ease forwards" },
          _open: { animation: "fadeIn 150ms ease" },
        })}
      />
      <div
        ref={contentRef}
        data-slot={`${slot}-content`}
        data-state={state}
        className={css({ position: "fixed", zIndex: "50" }, cssProp)}
      >
        {children}
      </div>
    </dialog>
  );
}
