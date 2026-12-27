"use client";

import { useState } from "react";
import { HandArt } from "@/components/lull/hand-art";
import { PROGRAM_TYPE_LABELS } from "@/db/schema";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { InviteTab, inviteLinkStyle } from "./invite-parts";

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
    <li
      className={css({
        display: "grid",
        gridTemplateColumns: "54px minmax(0, 1fr)",
        alignItems: "baseline",
        gap: "3",
        borderColor: "rule",
        borderBottomWidth: "1.5px",
        borderStyle: "dotted",
        py: "3",
        lineHeight: "1.5",
        _last: { borderBottomWidth: "0" },
      })}
    >
      <span className={css({ textStyle: "num", fontSize: "sm" })}>
        {program.scheduledTime ?? ""}
      </span>
      {isPerformance ? (
        <span className={css({ minW: "0" })}>
          {program.pieces.map((piece) => (
            <b key={piece.id} className={css({ display: "block" })}>
              {piece.title}
            </b>
          ))}
          {credit && (
            <span
              className={css({
                display: "block",
                color: "ink2",
                fontSize: "xs",
              })}
            >
              {credit}
            </span>
          )}
        </span>
      ) : (
        <span
          className={css({
            display: "flex",
            minW: "0",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "2",
          })}
        >
          <InviteTab tone="line">{PROGRAM_TYPE_LABELS[program.type]}</InviteTab>
          <span className={css({ color: "ink2", fontSize: "xs" })}>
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
    <section
      aria-label="プログラム"
      className={css({
        position: "relative",
        display: "flex",
        flexDirection: "column",
      })}
    >
      {collapsible && (
        <div
          className={css(
            {
              display: { base: "flex", lg: "none" },
              alignItems: "center",
              justifyContent: "space-between",
              borderColor: "rule",
              borderTopWidth: "1.5px",
              borderStyle: "dotted",
              pt: "3",
            },
            open && { pb: "2" },
          )}
        >
          <span
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <InviteTab>Set list</InviteTab>
            <span className={css({ fontSize: "13px", color: "ink2" })}>
              {count}
            </span>
          </span>
          <button
            type="button"
            className={css(inviteLinkStyle)}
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
        className={css(
          { display: "flex", flexDirection: "column" },
          collapsed && { display: { base: "none", lg: "flex" } },
        )}
      >
        <div
          className={css(
            {
              display: "flex",
              flexDirection: { base: "column", lg: "row" },
              gap: "1",
              mt: { lg: "3" },
              alignItems: { lg: "center" },
              justifyContent: { lg: "space-between" },
            },
            collapsible && { display: { base: "none", lg: "flex" } },
          )}
        >
          <InviteTab css={css.raw({ display: { lg: "none" } })}>
            Set list
          </InviteTab>
          <h2
            className={css({
              textStyle: "cond",
              fontSize: { base: "38px", lg: "40px" },
            })}
          >
            Program
          </h2>
          <span
            className={css({
              display: { base: "none", lg: "inline" },
              color: "ink2",
              fontSize: "xs",
            })}
          >
            {caption ?? count}
          </span>
          {caption && (
            <span
              className={css({
                color: "ink2",
                fontSize: "xs",
                display: { lg: "none" },
              })}
            >
              {caption}
            </span>
          )}
        </div>
        {art && !collapsible && (
          <HandArt
            art="piano"
            lid
            tone="wine"
            width={78}
            strokeWidth={1.7}
            css={css.raw({
              position: "absolute",
              top: "0",
              right: "0",
              display: { lg: "none" },
            })}
          />
        )}
        <ol className={css({ display: "flex", flexDirection: "column" })}>
          {programs.map((program) => (
            <ProgramItem key={program.id} program={program} />
          ))}
        </ol>
      </div>
    </section>
  );
}
