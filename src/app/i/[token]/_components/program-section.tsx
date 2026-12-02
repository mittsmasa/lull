"use client";

import { useState } from "react";
import { HandArt } from "@/components/lull/hand-art";
import { PROGRAM_TYPE_LABELS } from "@/db/schema";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { cn } from "@/lib/utils";
import { InviteTab, inviteLinkClass } from "./invite-parts";

/** 演奏の数（「全 N 演目」） */
export function countPerformances(programs: ProgramWithPerformers[]): number {
  return programs.filter((p) => p.type === "performance").length;
}

function ProgramItem({ program }: { program: ProgramWithPerformers }) {
  const performers = program.performers.map((p) => p.displayName).join("・");
  const isPerformance = program.type === "performance";
  const composers = [
    ...new Set(
      program.pieces
        .map((piece) => piece.composer)
        .filter((c): c is string => !!c),
    ),
  ].join("、");
  const credit = [composers, performers].filter(Boolean).join(" ・ ");

  return (
    <li className="grid grid-cols-[54px_minmax(0,1fr)] items-baseline gap-3 border-rule border-b-[1.5px] border-dotted py-3 leading-[1.5] last:border-b-0">
      <span className="font-num text-sm">{program.scheduledTime ?? ""}</span>
      {isPerformance ? (
        <span className="min-w-0">
          {program.pieces.map((piece) => (
            <b key={piece.id} className="block">
              {piece.title}
            </b>
          ))}
          {credit && <span className="block text-ink2 text-xs">{credit}</span>}
        </span>
      ) : (
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <InviteTab tone="line">{PROGRAM_TYPE_LABELS[program.type]}</InviteTab>
          <span className="text-ink2 text-xs">
            {[
              program.pieces[0]?.title,
              performers,
              program.estimatedDuration
                ? `${program.estimatedDuration} 分`
                : null,
            ]
              .filter(Boolean)
              .join(" ・ ")}
          </span>
        </span>
      )}
    </li>
  );
}

/**
 * 招待状のプログラム。
 * collapsible のときモバイルでは畳んで出し（「プログラムを見る」）、PC では常に開く。
 */
export function ProgramSection({
  programs,
  collapsible = false,
  caption,
  art = true,
}: {
  programs: ProgramWithPerformers[];
  collapsible?: boolean;
  /** 見出しの右に添える文（終演後の日付・会場など）。既定は「全 N 演目」 */
  caption?: string;
  art?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (programs.length === 0) return null;
  const count = `全 ${countPerformances(programs)} 演目`;
  const listId = "invite-program-list";
  const collapsed = collapsible && !open;

  return (
    <section aria-label="プログラム" className="relative flex flex-col">
      {collapsible && (
        <div
          className={cn(
            "flex items-center justify-between border-rule border-t-[1.5px] border-dotted pt-3 lg:hidden",
            open && "pb-2",
          )}
        >
          <span className="flex items-center gap-2.5">
            <InviteTab>Set list</InviteTab>
            <span className="text-[13px] text-ink2">{count}</span>
          </span>
          <button
            type="button"
            className={inviteLinkClass}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "プログラムを閉じる" : "プログラムを見る"}
          </button>
        </div>
      )}
      <div
        id={listId}
        className={cn("flex flex-col", collapsed && "hidden lg:flex")}
      >
        <div
          className={cn(
            "flex flex-col gap-1 lg:mt-3 lg:flex-row lg:items-center lg:justify-between",
            collapsible && "hidden lg:flex",
          )}
        >
          <InviteTab className="lg:hidden">Set list</InviteTab>
          <h2 className="font-cond text-[38px] lg:text-[40px]">Program</h2>
          <span className="hidden text-ink2 text-xs lg:inline">
            {caption ?? count}
          </span>
          {caption && (
            <span className="text-ink2 text-xs lg:hidden">{caption}</span>
          )}
        </div>
        {art && !collapsible && (
          <HandArt
            art="piano"
            lid
            tone="wine"
            width={78}
            strokeWidth={1.7}
            className="absolute top-0 right-0 lg:hidden"
          />
        )}
        <ol className="flex flex-col">
          {programs.map((program) => (
            <ProgramItem key={program.id} program={program} />
          ))}
        </ol>
      </div>
    </section>
  );
}
