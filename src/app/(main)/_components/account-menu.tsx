"use client";

import { DotsThree } from "@phosphor-icons/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { css } from "@/styled-system/css";
import { signOutAndReload } from "./sign-out";

/**
 * モバイルの上部バー右端の「⋯」。デザインに置き場の無い移動（イベント一覧へ・設定）と
 * ログアウトをまとめる。
 */
export function AccountMenu({
  links = [],
}: {
  /** ログアウトの上に並べる移動先 */
  links?: {
    href: string;
    label: string;
    /** ページの移り変わりの型（src/components/lull/transitions.tsx） */
    transitionTypes?: string[];
  }[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="メニュー">
          <DotsThree weight="bold" className={css({ size: "6" })} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width="compact">
        {links.map((link) => (
          <DropdownMenuItem key={link.href} asChild>
            <Link href={link.href} transitionTypes={link.transitionTypes}>
              {link.label}
            </Link>
          </DropdownMenuItem>
        ))}
        {links.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => void signOutAndReload()}>
          ログアウト
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
