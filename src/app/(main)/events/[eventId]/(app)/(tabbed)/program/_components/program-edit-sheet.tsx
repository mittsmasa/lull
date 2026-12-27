"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createProgram,
  updateProgram,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions";
import { SidePanel } from "@/app/(main)/events/[eventId]/_components/side-panel";
import { FieldError, Notice } from "@/components/lull/notice";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PROGRAM_TYPE_LABELS,
  PROGRAM_TYPES,
  type ProgramType,
} from "@/db/schema";
import { callAction } from "@/lib/call-action";
import type {
  MemberOption,
  ProgramWithPerformers,
} from "@/lib/queries/programs";
import { css } from "@/styled-system/css";

type PieceDraft = { key: string; title: string; composer: string };

let pieceKey = 0;
const newPiece = (title = "", composer = ""): PieceDraft => {
  pieceKey += 1;
  return { key: `piece-${pieceKey}`, title, composer };
};

type FieldKey =
  | "type"
  | "pieces"
  | "performerIds"
  | "scheduledTime"
  | "estimatedDuration"
  | "note";

/** サーバーの fieldErrors のキーを、欄のそばに出す文に置き換える */
function fieldMessage(
  key: FieldKey,
  type: ProgramType,
  server: string,
): string {
  switch (key) {
    case "pieces":
      return type === "performance"
        ? "曲名を 1 つ以上入れてください。"
        : "タイトルを入れてください。";
    case "performerIds":
      return server;
    case "scheduledTime":
      return "予定時刻は 19:40 の形で入れてください。";
    case "estimatedDuration":
      return "所要は 1〜999 の分で入れてください。";
    case "note":
      return "備考は 500 文字までです。";
    case "type":
      return "種別を選んでください。";
  }
}

/** パネルで開いているもの。?edit=new は追加、?edit=:programId は編集 */
export type ProgramEditing =
  | { mode: "new" }
  | { mode: "edit"; program: ProgramWithPerformers };

/**
 * M6-edit 演目の編集（?edit=:programId、追加は ?edit=new）。
 * モバイルは全画面、PC は一覧の右のパネル。種別を最初に選び、形を切り替える。
 * 演奏は曲目と出演者、それ以外はタイトルだけ。削除は確認せず、一覧に戻って取り消しのトーストを出す（K1）
 */
export function ProgramEditSheet({
  eventId,
  members,
  editing,
  onClose,
  onDelete,
}: {
  eventId: string;
  members: MemberOption[];
  editing: ProgramEditing;
  onClose: () => void;
  onDelete: (program: ProgramWithPerformers) => void;
}) {
  const id = useId();
  const formId = `${id}-form`;
  const isNew = editing.mode === "new";
  const program = editing.mode === "edit" ? editing.program : undefined;
  const formRef = useRef<HTMLFormElement>(null);

  const [type, setType] = useState<ProgramType>(program?.type ?? "performance");
  const [pieces, setPieces] = useState<PieceDraft[]>(() =>
    program && program.type === "performance" && program.pieces.length > 0
      ? program.pieces.map((p) => newPiece(p.title, p.composer ?? ""))
      : [newPiece()],
  );
  const [title, setTitle] = useState(
    program && program.type !== "performance"
      ? (program.pieces[0]?.title ?? "")
      : "",
  );
  const [performerIds, setPerformerIds] = useState<string[]>(
    program?.performers.map((p) => p.memberId) ?? [],
  );
  const [scheduledTime, setScheduledTime] = useState(
    program?.scheduledTime ?? "",
  );
  const [duration, setDuration] = useState(
    program?.estimatedDuration != null ? String(program.estimatedDuration) : "",
  );
  const [note, setNote] = useState(program?.note ?? "");
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [isPending, startTransition] = useTransition();

  const touch = () => setDirty(true);
  const requestClose = () => {
    if (dirty) setConfirmingClose(true);
    else onClose();
  };

  // 保存に失敗したら最初のエラーの欄へ移る
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [errors]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const isPerformance = type === "performance";
    const data = {
      type,
      // 演奏以外はタイトル 1 つ。演奏から切り替えたときの曲目と出演者はここで外れる
      pieces: isPerformance
        ? pieces.map((p) => ({ title: p.title, composer: p.composer }))
        : [{ title, composer: "" }],
      scheduledTime,
      estimatedDuration: duration,
      note,
      performerIds: isPerformance ? performerIds : [],
    };
    setFormError(null);
    startTransition(async () => {
      const outcome = await callAction(() =>
        program
          ? updateProgram(eventId, program.id, data)
          : createProgram(eventId, data),
      );
      if (!outcome.sent) {
        setErrors({});
        setFormError(
          "通信できませんでした。電波のよい場所で、もう一度保存してください。",
        );
        return;
      }
      const { result } = outcome;
      if (result === null) {
        setErrors({});
        toast.success(isNew ? "演目を追加しました" : "演目を保存しました");
        onClose();
        return;
      }
      if (result.fieldErrors) {
        const next: Partial<Record<FieldKey, string>> = {};
        for (const [key, message] of Object.entries(result.fieldErrors)) {
          next[key as FieldKey] = fieldMessage(key as FieldKey, type, message);
        }
        setErrors(next);
      } else {
        setErrors({});
        setFormError(result.error);
      }
    });
  };

  const sheetTitle = isNew ? "演目を追加" : "演目の編集";
  const saveLabel = isPending ? "保存しています…" : "保存";
  const ids = {
    title: `${id}-title`,
    time: `${id}-time`,
    duration: `${id}-duration`,
    note: `${id}-note`,
    pieces: `${id}-pieces`,
    performers: `${id}-performers`,
  };

  return (
    <>
      <SidePanel
        title={sheetTitle}
        description="種別を選び、曲目や出演者、予定時刻を入れて保存します"
        onClose={requestClose}
        headerEnd={
          <div className={css({ display: { base: "flex", md: "none" } })}>
            <Button type="submit" form={formId} size="sm" disabled={isPending}>
              {saveLabel}
            </Button>
          </div>
        }
      >
        <form
          id={formId}
          ref={formRef}
          onSubmit={handleSubmit}
          onChange={touch}
          noValidate
          className={css({
            display: "flex",
            flex: "1",
            flexDirection: "column",
          })}
        >
          <fieldset
            disabled={isPending}
            className={css({ display: "contents" })}
          >
            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "3.5",
                px: "18px",
                pb: "3.5",
              })}
            >
              {formError && (
                <Notice title="保存できませんでした" live>
                  {formError}
                </Notice>
              )}
              <TypeSegment
                value={type}
                onChange={(next) => {
                  setType(next);
                  touch();
                }}
              />
            </div>

            {type === "performance" ? (
              <>
                <section
                  aria-labelledby={ids.pieces}
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    gap: "2.5",
                    borderColor: "rule",
                    borderTopWidth: "1px",
                    px: "18px",
                    py: "3.5",
                  })}
                >
                  <h3
                    id={ids.pieces}
                    className={css({ fontWeight: "bold", fontSize: "13px" })}
                  >
                    曲目
                    <span
                      className={css({
                        ml: "1",
                        fontWeight: "medium",
                        color: "wine",
                        fontSize: "xs",
                      })}
                    >
                      ※1 曲以上
                    </span>
                  </h3>
                  <ol
                    className={css({
                      display: "flex",
                      flexDirection: "column",
                      gap: "2.5",
                    })}
                  >
                    {pieces.map((piece, index) => (
                      <li
                        key={piece.key}
                        className={css({
                          display: "flex",
                          flexDirection: "column",
                          gap: "2",
                          borderRadius: "10px",
                          bg: "paper",
                          px: "3.5",
                          py: "3",
                        })}
                      >
                        <div
                          className={css({
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                          })}
                        >
                          <span
                            className={css({ color: "ink2", fontSize: "xs" })}
                          >
                            {index + 1} 曲目
                          </span>
                          {pieces.length > 1 && (
                            <button
                              type="button"
                              className={css({
                                color: "ink2",
                                fontSize: "xs",
                                textDecorationLine: "underline",
                                textUnderlineOffset: "3px",
                              })}
                              onClick={() => {
                                setPieces((prev) =>
                                  prev.filter((p) => p.key !== piece.key),
                                );
                                touch();
                              }}
                            >
                              この曲を外す
                            </button>
                          )}
                        </div>
                        <Input
                          aria-label={`${index + 1} 曲目の曲名`}
                          placeholder="曲名"
                          value={piece.title}
                          maxLength={200}
                          aria-invalid={
                            index === 0 && errors.pieces ? true : undefined
                          }
                          aria-describedby={
                            index === 0 && errors.pieces
                              ? `${ids.pieces}-error`
                              : undefined
                          }
                          onChange={(e) =>
                            setPieces((prev) =>
                              prev.map((p) =>
                                p.key === piece.key
                                  ? { ...p, title: e.target.value }
                                  : p,
                              ),
                            )
                          }
                        />
                        <Input
                          aria-label={`${index + 1} 曲目の作曲者`}
                          placeholder="作曲者・編曲者など（任意）"
                          value={piece.composer}
                          maxLength={200}
                          onChange={(e) =>
                            setPieces((prev) =>
                              prev.map((p) =>
                                p.key === piece.key
                                  ? { ...p, composer: e.target.value }
                                  : p,
                              ),
                            )
                          }
                        />
                      </li>
                    ))}
                  </ol>
                  {errors.pieces && (
                    <FieldError id={`${ids.pieces}-error`}>
                      {errors.pieces}
                    </FieldError>
                  )}
                  <Button
                    type="button"
                    variant="quiet"
                    width="full"
                    onClick={() => {
                      setPieces((prev) => [...prev, newPiece()]);
                      touch();
                    }}
                  >
                    曲を追加
                  </Button>
                </section>

                <section
                  aria-labelledby={ids.performers}
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    gap: "2.5",
                    borderColor: "rule",
                    borderTopWidth: "1px",
                    px: "18px",
                    py: "3.5",
                  })}
                >
                  <h3
                    id={ids.performers}
                    className={css({ fontWeight: "bold", fontSize: "13px" })}
                  >
                    出演者
                    <span
                      className={css({
                        ml: "1",
                        fontWeight: "medium",
                        color: "wine",
                        fontSize: "xs",
                      })}
                    >
                      ※1 人以上
                    </span>
                  </h3>
                  {members.length === 0 ? (
                    <p className={css({ fontSize: "13px", color: "ink2" })}>
                      選べる出演者がいません。出演者を招くと選べます。
                    </p>
                  ) : (
                    <div
                      className={css({
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "2",
                      })}
                      aria-invalid={errors.performerIds ? true : undefined}
                      aria-describedby={
                        errors.performerIds
                          ? `${ids.performers}-error`
                          : undefined
                      }
                      tabIndex={errors.performerIds ? -1 : undefined}
                    >
                      {members.map((member) => {
                        const on = performerIds.includes(member.id);
                        return (
                          <button
                            key={member.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                              setPerformerIds((prev) =>
                                on
                                  ? prev.filter((x) => x !== member.id)
                                  : [...prev, member.id],
                              );
                              touch();
                            }}
                            className={css(
                              {
                                display: "inline-flex",
                                h: "9",
                                alignItems: "center",
                                borderRadius: "full",
                                px: "3",
                                fontSize: "13px",
                                overflowWrap: "anywhere",
                              },
                              on
                                ? {
                                    bg: "wineTint",
                                    fontWeight: "bold",
                                    color: "wine",
                                    shadow: "inset 0 0 0 1.5px var(--l-wine)",
                                  }
                                : {
                                    color: "ink2",
                                    shadow: "inset 0 0 0 1px var(--l-line)",
                                  },
                            )}
                          >
                            {on && (
                              <span
                                aria-hidden="true"
                                className={css({ mr: "1" })}
                              >
                                ✓
                              </span>
                            )}
                            {member.displayName}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {errors.performerIds && (
                    <FieldError id={`${ids.performers}-error`}>
                      {errors.performerIds}
                    </FieldError>
                  )}
                </section>
              </>
            ) : (
              <div
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "1",
                  borderColor: "rule",
                  borderTopWidth: "1px",
                  px: "18px",
                  py: "3.5",
                })}
              >
                <Label htmlFor={ids.title}>
                  タイトル
                  <span
                    className={css({
                      fontWeight: "medium",
                      color: "wine",
                      fontSize: "xs",
                    })}
                  >
                    ※必須
                  </span>
                </Label>
                <Input
                  id={ids.title}
                  value={title}
                  maxLength={200}
                  placeholder={PROGRAM_TYPE_LABELS[type]}
                  aria-invalid={errors.pieces ? true : undefined}
                  aria-describedby={
                    errors.pieces ? `${ids.title}-error` : undefined
                  }
                  onChange={(e) => setTitle(e.target.value)}
                />
                {errors.pieces && (
                  <FieldError id={`${ids.title}-error`}>
                    {errors.pieces}
                  </FieldError>
                )}
              </div>
            )}

            <div
              className={css({
                display: "flex",
                flexDirection: "column",
                gap: "3.5",
                borderColor: "rule",
                borderTopWidth: "1px",
                px: "18px",
                py: "3.5",
              })}
            >
              <div
                className={css({
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: "3",
                })}
              >
                <div
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    gap: "1",
                  })}
                >
                  <Label htmlFor={ids.time}>予定時刻</Label>
                  <Input
                    id={ids.time}
                    type="time"

                    value={scheduledTime}
                    aria-invalid={errors.scheduledTime ? true : undefined}
                    onChange={(e) => setScheduledTime(e.target.value)}
                  />
                  {errors.scheduledTime && (
                    <FieldError>{errors.scheduledTime}</FieldError>
                  )}
                </div>
                <div
                  className={css({
                    display: "flex",
                    flexDirection: "column",
                    gap: "1",
                  })}
                >
                  <Label htmlFor={ids.duration}>所要（分）</Label>
                  <Input
                    id={ids.duration}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={999}
                    placeholder="1〜999"

                    value={duration}
                    aria-invalid={errors.estimatedDuration ? true : undefined}
                    onChange={(e) => setDuration(e.target.value)}
                  />
                  {errors.estimatedDuration && (
                    <FieldError>{errors.estimatedDuration}</FieldError>
                  )}
                </div>
              </div>
              <div
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "1",
                })}
              >
                <Label htmlFor={ids.note}>備考</Label>
                <Textarea
                  id={ids.note}
                  rows={2}
                  maxLength={500}
                  placeholder={
                    type === "performance"
                      ? "連弾。譜めくりあり など"
                      : "カウンターで一杯どうぞ など"
                  }
                  value={note}
                  aria-invalid={errors.note ? true : undefined}
                  onChange={(e) => setNote(e.target.value)}
                />
                {errors.note && <FieldError>{errors.note}</FieldError>}
              </div>
              {type !== "performance" && (
                <p className={css({ color: "ink2", fontSize: "xs" })}>
                  演奏以外は曲目と出演者を持ちません。演奏から切り替えると、入力済みの曲目と出演者は保存時に外れます。
                </p>
              )}
            </div>

            <div
              className={css({
                mt: "auto",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
                px: "18px",
                pt: "2",
                pb: "7",
              })}
            >
              {program ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => onDelete(program)}
                >
                  この演目を削除
                </Button>
              ) : (
                <span />
              )}
              <div className={css({ display: { base: "none", md: "flex" } })}>
                <Button type="submit">{saveLabel}</Button>
              </div>
            </div>
          </fieldset>
        </form>
      </SidePanel>

      <AlertDialog open={confirmingClose} onOpenChange={setConfirmingClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>入力内容の破棄</AlertDialogTitle>
            <AlertDialogDescription>
              保存していない変更があります。閉じると入力した内容は消えます。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>入力を続ける</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>
              破棄して閉じる
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** 種別のセグメント（.la-seg）。中身はラジオで、押すと形が切り替わる */
function TypeSegment({
  value,
  onChange,
}: {
  value: ProgramType;
  onChange: (next: ProgramType) => void;
}) {
  const name = useId();
  return (
    <fieldset
      className={css({
        m: "0",
        display: "grid",
        minW: "0",
        gridAutoColumns: "minmax(0, 1fr)",
        gridAutoFlow: "column",
        overflow: "hidden",
        borderRadius: "md",
        borderWidth: "0",
        p: "0",
        fontSize: "13px",
        shadow: "inset 0 0 0 1.5px var(--l-line)",
      })}
    >
      <legend className={css({ srOnly: true })}>種別</legend>
      {PROGRAM_TYPES.map((t) => (
        <label
          key={t}
          className={css({
            display: "flex",
            minH: "10",
            cursor: "pointer",
            alignItems: "center",
            justifyContent: "center",
            color: "ink2",
            _hasChecked: { bg: "wine", fontWeight: "bold", color: "ticket" },
            _hasFocusVisible: { ring: "inside" },
          })}
        >
          <input
            type="radio"
            name={name}
            value={t}
            checked={t === value}
            onChange={() => onChange(t)}
            className={css({ srOnly: true })}
          />
          {PROGRAM_TYPE_LABELS[t]}
        </label>
      ))}
    </fieldset>
  );
}
