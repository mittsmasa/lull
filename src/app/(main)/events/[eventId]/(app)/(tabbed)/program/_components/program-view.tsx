"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useId, useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import {
  deleteProgram,
  reorderPrograms,
  toggleShowProgram,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions";
import {
  PageBody,
  PageHead,
  surfaceStyle,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { EmptyState } from "@/components/lull/empty-state";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { MemberRole } from "@/db/schema";
import { useDeferredDelete } from "@/hooks/use-deferred-delete";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import {
  formatDurationSummary,
  selectProgramHeadline,
  selectReorderAvailability,
  summarizeProgramDuration,
} from "@/lib/program-view";
import type {
  EventForProgramManagement,
  MemberOption,
  ProgramWithPerformers,
} from "@/lib/queries/programs";
import { setSearchParams } from "@/lib/search-params";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";
import { type ProgramEditing, ProgramEditSheet } from "./program-edit-sheet";
import { ProgramList } from "./program-list";

type Props = {
  event: EventForProgramManagement;
  programs: ProgramWithPerformers[];
  members: MemberOption[];
  role: MemberRole;
};

/**
 * M6 プログラム。当日の順に並べた 1 本の列。つまみで並べ替え、行を押すと編集（?edit=）。
 * 予定時刻・所要が未定の行は目立たせ、所要の合計を下に出す。終了後は読むだけ。
 * 削除は確認せず、トーストで取り消せる（K1）
 */
export function ProgramView({ event, programs, members, role }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isOrganizer = role === "organizer";
  const canModify = event.status !== "finished";

  const { schedule, hiddenIds, settling } = useDeferredDelete(
    async (programId) => {
      const outcome = await callAction(() =>
        deleteProgram(event.id, programId),
      );
      if (outcome.sent && !outcome.result?.error) return true;
      toast.error(
        outcome.sent
          ? `演目を削除できませんでした。${outcome.result?.error}`
          : "演目を削除できませんでした。通信を確かめて、もう一度削除してください。",
      );
      router.refresh();
      return false;
    },
  );

  const visible = programs.filter((p) => !hiddenIds.has(p.id));
  const performerFilter = searchParams.get("performer");
  const filterMember = performerFilter
    ? members.find((m) => m.id === performerFilter)
    : undefined;
  const listed = filterMember
    ? visible.filter((p) =>
        p.performers.some((pp) => pp.memberId === filterMember.id),
      )
    : visible;

  const editParam = canModify ? searchParams.get("edit") : null;
  const editing: ProgramEditing | null =
    editParam === "new"
      ? ({ mode: "new" } as const)
      : editParam
        ? (() => {
            const program = visible.find((p) => p.id === editParam);
            return program ? ({ mode: "edit", program } as const) : null;
          })()
        : null;

  const openEdit = (id: string) => setSearchParams({ edit: id }, "push");
  const closeEdit = () => setSearchParams({ edit: null });

  const summary = summarizeProgramDuration(visible);
  const summaryText = formatDurationSummary(summary, visible.length);
  const reorder = selectReorderAvailability({
    canModify,
    filtered: filterMember !== undefined,
    rowCount: listed.length,
    deleteSettling: settling,
  });

  return (
    <PageBody>
      <PageHead
        eyebrow="Program"
        title="プログラム"
        action={
          <>
            {isOrganizer && (
              <ShowProgramToggle
                eventId={event.id}
                showProgram={event.showProgram}
                css={css.raw({ display: { base: "none", md: "flex" } })}
              />
            )}
            {canModify && (
              <Button size="pageAction" onClick={() => openEdit("new")}>
                演目を追加
              </Button>
            )}
          </>
        }
      />
      {isOrganizer && (
        <ShowProgramToggle
          eventId={event.id}
          showProgram={event.showProgram}
          css={css.raw({
            justifyContent: "space-between",
            display: { md: "none" },
          })}
        />
      )}

      {filterMember && (
        <Notice
          tone="info"
          css={css.raw({
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gapX: "3",
            gapY: "1",
          })}
        >
          <span>
            {filterMember.displayName}さんの演目だけを表示しています（
            {listed.length} 件）。
          </span>
          <button
            type="button"
            className={css({
              fontSize: "13px",
              color: "ink",
              textDecorationLine: "underline",
              textUnderlineOffset: "3px",
            })}
            onClick={() => setSearchParams({ performer: null })}
          >
            すべて表示
          </button>
        </Notice>
      )}

      {visible.length === 0 ? (
        <EmptyState
          css={css.raw(surfaceStyle, { px: "4", py: "5" })}
          title="演目はありません。"
          description={
            canModify
              ? "「演目を追加」から当日の順に並べます。並びはあとからつまみで変えられます。"
              : "この発表会には演目が登録されていません。"
          }
          action={
            canModify && (
              <Button variant="outline" onClick={() => openEdit("new")}>
                演目を追加
              </Button>
            )
          }
        />
      ) : (
        <ProgramList
          programs={listed}
          allPrograms={visible}
          draggable={reorder.enabled}
          canModify={canModify}
          selectedId={editing?.mode === "edit" ? editing.program.id : null}
          onOpen={openEdit}
          onReorder={(ids) => callAction(() => reorderPrograms(event.id, ids))}
        />
      )}

      {visible.length > 0 && (
        <div
          className={css({
            display: "flex",
            flexDirection: { base: "column", md: "row" },
            gap: "1",
            color: "ink2",
            fontSize: "xs",
            justifyContent: { md: "space-between" },
          })}
        >
          {summaryText && <p>{summaryText}</p>}
          {!reorder.enabled && reorder.reason && (
            <p role="status">{reorder.reason}</p>
          )}
          <p>
            {canModify
              ? "ほかのメンバーも編集できます。最後に保存した内容が残ります。"
              : "終了した発表会のプログラムは読むだけです。"}
          </p>
        </div>
      )}

      {editing && (
        <ProgramEditSheet
          key={editing.mode === "edit" ? editing.program.id : "new"}
          eventId={event.id}
          members={members}
          editing={editing}
          onClose={closeEdit}
          onDelete={(program) => {
            closeEdit();
            const { title } = selectProgramHeadline(program);
            schedule(
              program.id,
              title ? `「${title}」を削除しました` : "演目を削除しました",
            );
          }}
        />
      )}
    </PageBody>
  );
}

// ============================================================
// 招待状に表示（主催者）
// ============================================================

function ShowProgramToggle({
  eventId,
  showProgram,
  css: cssProp,
}: {
  eventId: string;
  showProgram: boolean;
  css?: SystemStyleObject;
}) {
  const id = useId();
  const [optimistic, setOptimistic] = useOptimistic(showProgram);
  const [, startTransition] = useTransition();
  return (
    <div
      className={css(
        { display: { base: "flex" }, alignItems: "center", gap: "2.5" },
        cssProp,
      )}
    >
      <Label htmlFor={id} variant="quiet">
        招待状に表示
      </Label>
      <Switch
        id={id}
        checked={optimistic}
        onCheckedChange={(checked) => {
          startTransition(async () => {
            setOptimistic(checked);
            const outcome = await callAction(() =>
              toggleShowProgram(eventId, checked),
            );
            if (!outcome.sent) toast.error(ACTION_UNSENT_MESSAGE);
            else if (outcome.result?.error) toast.error(outcome.result.error);
            else
              toast.success(
                checked
                  ? "招待状にプログラムを出しました"
                  : "招待状のプログラムを隠しました",
              );
          });
        }}
      />
    </div>
  );
}
