"use client";

import { Circle } from "@phosphor-icons/react";
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type * as React from "react";
import { createPortal } from "react-dom";
import { Slot } from "@/components/ui/slot";
import type { Unstyled } from "@/components/ui/types";
import { useMounted } from "@/hooks/use-mounted";
import { usePresence } from "@/hooks/use-presence";
import { lockScroll } from "@/lib/scroll-lock";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

type MenuContextValue = {
  open: boolean;
  /** first: キー操作で開いた。最初の項目にフォーカスする */
  openMenu: (focus: "first" | "menu") => void;
  /** 閉じて、開いたボタンへフォーカスを戻す */
  closeMenu: () => void;
  initialFocus: "first" | "menu";
  id: string;
  triggerRef: React.RefObject<HTMLElement | null>;
};

const MenuContext = createContext<MenuContextValue | null>(null);

function useMenu(): MenuContextValue {
  const context = useContext(MenuContext);
  if (!context) throw new Error("メニューの部品は DropdownMenu の中に置く");
  return context;
}

function DropdownMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [initialFocus, setInitialFocus] = useState<"first" | "menu">("menu");
  const id = useId();
  const triggerRef = useRef<HTMLElement>(null);
  return (
    <MenuContext
      value={{
        open,
        openMenu: (focus) => {
          setInitialFocus(focus);
          setOpen(true);
        },
        closeMenu: () => {
          triggerRef.current?.focus({ preventScroll: true });
          setOpen(false);
        },
        initialFocus,
        id,
        triggerRef,
      }}
    >
      {children}
    </MenuContext>
  );
}

/** メニューを開くボタン。子に button を 1 つ置く */
function DropdownMenuTrigger({
  children,
}: {
  asChild: true;
  children: React.ReactElement;
}) {
  const { open, openMenu, id, triggerRef } = useMenu();
  return (
    <Slot
      ref={triggerRef}
      id={`${id}-trigger`}
      data-slot="dropdown-menu-trigger"
      data-state={open ? "open" : "closed"}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      // キーボードや読み上げソフトからの click は detail が 0 になる
      onClick={(event) => openMenu(event.detail === 0 ? "first" : "menu")}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown") return;
        event.preventDefault();
        openMenu("first");
      }}
    >
      {children}
    </Slot>
  );
}

type Align = "start" | "center" | "end";

/** トリガーとメニューの間 */
const gap = 4;

/** トリガーの下に置く。入りきらず、上のほうが広ければ上に出す。左右は画面の中へずらす */
function placeMenu(menu: HTMLElement, trigger: HTMLElement, align: Align) {
  const anchor = trigger.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight;
  menu.style.maxHeight = "";
  const { offsetWidth: width, offsetHeight: height } = menu;

  const below = viewportHeight - anchor.bottom - gap;
  const above = anchor.top - gap;
  const side = height > below && above > below ? "top" : "bottom";
  const available = Math.max(side === "bottom" ? below : above, 0);
  const shownHeight = Math.min(height, available);

  const wanted = {
    start: anchor.left,
    center: anchor.left + (anchor.width - width) / 2,
    end: anchor.right - width,
  }[align];
  const left = Math.max(0, Math.min(wanted, viewportWidth - width));
  const top =
    side === "bottom" ? anchor.bottom + gap : anchor.top - gap - shownHeight;

  menu.dataset.side = side;
  menu.dataset.align = align;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.maxHeight = `${available}px`;
  const originX = Math.max(
    0,
    Math.min(anchor.left + anchor.width / 2 - left, width),
  );
  menu.style.transformOrigin = `${originX}px ${side === "bottom" ? "0" : "100%"}`;
}

const menuWidth = {
  /** 中身の幅。短い項目だけでも 176px は取る */
  compact: css.raw({ minW: "44" }),
  /** 中身の幅。長くても 280px まで */
  fluid: css.raw({ minW: "8rem", maxW: "280px" }),
  /** 280px。項目に説明が付くとき */
  wide: css.raw({ w: "280px" }),
};

function DropdownMenuContent(
  props: Unstyled<React.ComponentProps<"div">> & {
    align?: Align;
    width?: keyof typeof menuWidth;
  },
) {
  const { open } = useMenu();
  const menuRef = useRef<HTMLDivElement>(null);
  const present = usePresence(open, [menuRef]);
  const mounted = useMounted();
  if (!mounted || !present) return null;
  return createPortal(
    <MenuPanel {...props} menuRef={menuRef} />,
    document.body,
  );
}

const itemsOf = (menu: HTMLElement) => [
  ...menu.querySelectorAll<HTMLElement>(
    '[role^="menuitem"]:not([aria-disabled="true"])',
  ),
];

const textOf = (element: HTMLElement) =>
  (element.textContent ?? "").trim().toLowerCase();

function MenuPanel({
  menuRef,
  align = "center",
  width = "compact",
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuContent> & {
  menuRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { open, closeMenu, initialFocus, id, triggerRef } = useMenu();
  const layerRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const menu = menuRef.current;
    const trigger = triggerRef.current;
    if (!layer || !menu || !trigger) return;
    // iOS 16 以前は popover が無い。そのときは z-index の重なりで出す
    if ("showPopover" in layer) layer.showPopover();
    const place = () => placeMenu(menu, trigger, align);
    place();
    window.addEventListener("resize", place);
    const unlock = lockScroll();
    return () => {
      window.removeEventListener("resize", place);
      unlock();
    };
  }, [align, menuRef, triggerRef]);

  // 閉じるアニメーションの間に開き直すと、要素は残ったまま open だけが戻る。
  // そのときもフォーカスを入れるため、上の effect と分ける
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const first = initialFocus === "first" ? itemsOf(menu)[0] : undefined;
    (first ?? menu).focus({ preventScroll: true });
  }, [open, initialFocus, menuRef]);

  /** 続けて打った文字の先頭一致。同じ文字のくり返しは、その文字で始まる次の項目へ送る */
  const findByTyping = (key: string, items: HTMLElement[], index: number) => {
    const now = Date.now();
    const text = now - typed.current.at < 1000 ? typed.current.text + key : key;
    typed.current = { text, at: now };
    const repeated = [...text].every((char) => char === text[0]);
    const search = (repeated ? text[0] : text).toLowerCase();
    // 1 文字なら次の項目から、続きを打っているならいまの項目から探す
    const start = Math.max(index, 0) + (search.length === 1 ? 1 : 0);
    const rotated = items.map((_, i) => items[(start + i) % items.length]);
    return rotated.find((item) => textOf(item).startsWith(search));
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = itemsOf(event.currentTarget);
    const current = document.activeElement as HTMLElement | null;
    const index = current ? items.indexOf(current) : -1;
    const typing =
      typed.current.text !== "" && Date.now() - typed.current.at < 1000;
    let next: HTMLElement | undefined;
    switch (event.key) {
      case "Escape":
      case "Tab":
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      case "ArrowDown":
        next = items[index + 1];
        break;
      case "ArrowUp":
        next = index < 0 ? items.at(-1) : items[index - 1];
        break;
      case "Home":
        next = items[0];
        break;
      case "End":
        next = items.at(-1);
        break;
      case "Enter":
        event.preventDefault();
        if (index >= 0) items[index].click();
        return;
      default:
        if (event.key === " " && !typing) {
          event.preventDefault();
          if (index >= 0) items[index].click();
          return;
        }
        if (event.key.length !== 1) return;
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        next = findByTyping(event.key, items, index);
    }
    event.preventDefault();
    next?.focus();
  };

  return (
    // 画面全体を覆い、外側を押しても下の画面は反応せず、閉じるだけにする
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      ref={layerRef}
      popover="manual"
      className={css({
        position: "fixed",
        inset: "0",
        zIndex: "50",
        m: "0",
        size: "full",
        overflow: "visible",
        borderWidth: "0",
        bg: "transparent",
        p: "0",
        color: "ink",
      })}
      onClick={(event) => {
        if (open && event.target === event.currentTarget) closeMenu();
      }}
    >
      <div
        ref={menuRef}
        id={id}
        role="menu"
        tabIndex={-1}
        aria-orientation="vertical"
        aria-labelledby={`${id}-trigger`}
        data-slot="dropdown-menu-content"
        data-state={open ? "open" : "closed"}
        className={css(
          {
            position: "fixed",
            overflowX: "hidden",
            overflowY: "auto",
            borderRadius: "md",
            bg: "ticket",
            p: "1",
            shadow:
              "inset 0 0 0 1px var(--l-rule), 0 6px 18px rgba(43,34,32,0.16)",
            outline: "none",
            _closed: { animation: "popOut 150ms ease forwards" },
            _open: { animation: "menuIn 150ms ease" },
          },
          menuWidth[width],
        )}
        onKeyDown={onKeyDown}
        onPointerLeave={(event) => {
          if (open && event.pointerType === "mouse") {
            event.currentTarget.focus({ preventScroll: true });
          }
        }}
        {...props}
      >
        {children}
      </div>
    </div>
  );
}

type MenuItemProps = Omit<
  Unstyled<React.HTMLAttributes<HTMLElement>>,
  "onSelect"
> & {
  asChild?: boolean;
  disabled?: boolean;
  /** 選ばれて、メニューが閉じるときに呼ぶ */
  onSelect?: () => void;
};

function MenuItemBase({
  asChild = false,
  disabled = false,
  onSelect,
  css: cssProp,
  ...props
}: MenuItemProps & { css: SystemStyleObject }) {
  const { open, closeMenu } = useMenu();
  const Comp = asChild ? Slot : "div";
  return (
    <Comp
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      data-disabled={disabled ? "" : undefined}
      className={css(
        {
          position: "relative",
          display: "flex",
          cursor: "default",
          alignItems: "center",
          gap: "2",
          borderRadius: "sm",
          py: "1.5",
          fontSize: "sm",
          outline: "none",
          userSelect: "none",
          _focus: { bg: "wineTint", color: "ink" },
          "&[data-disabled]": { pointerEvents: "none", opacity: "0.5" },
        },
        cssProp,
      )}
      onClick={() => {
        if (disabled || !open) return;
        // フォーカスを先に戻す。onSelect が確認を開いたら、確認が閉じたあとここへ戻れる
        closeMenu();
        onSelect?.();
      }}
      onPointerMove={(event: React.PointerEvent<HTMLElement>) => {
        if (disabled || !open || event.pointerType !== "mouse") return;
        event.currentTarget.focus({ preventScroll: true });
      }}
      {...props}
    />
  );
}

function DropdownMenuItem(props: MenuItemProps) {
  return (
    <MenuItemBase
      role="menuitem"
      data-slot="dropdown-menu-item"
      css={css.raw({ px: "2" })}
      {...props}
    />
  );
}

const RadioContext = createContext<{
  value: string;
  onValueChange: (value: string) => void;
} | null>(null);

function DropdownMenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <RadioContext value={{ value, onValueChange }}>
      <div role="group" data-slot="dropdown-menu-radio-group">
        {children}
      </div>
    </RadioContext>
  );
}

function DropdownMenuRadioItem({
  value,
  children,
}: {
  value: string;
  children: React.ReactNode;
}) {
  const group = useContext(RadioContext);
  if (!group) throw new Error("RadioItem は RadioGroup の中に置く");
  const checked = group.value === value;
  return (
    <MenuItemBase
      role="menuitemradio"
      aria-checked={checked}
      data-slot="dropdown-menu-radio-item"
      css={css.raw({ pr: "2", pl: "8" })}
      onSelect={() => group.onValueChange(value)}
    >
      <span
        className={css({
          pointerEvents: "none",
          position: "absolute",
          left: "2",
          display: "flex",
          size: "3.5",
          alignItems: "center",
          justifyContent: "center",
        })}
      >
        {checked && (
          <Circle className={css({ size: "2", fill: "currentcolor" })} />
        )}
      </span>
      {children}
    </MenuItemBase>
  );
}

function DropdownMenuSeparator() {
  return (
    <hr
      data-slot="dropdown-menu-separator"
      className={css({
        mx: "-1",
        my: "1",
        h: "1px",
        borderWidth: "0",
        bg: "rule",
      })}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
};
