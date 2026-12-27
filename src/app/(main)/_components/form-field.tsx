import { FieldError } from "@/components/lull/notice";
import { Label } from "@/components/ui/label";
import { Slot } from "@/components/ui/slot";
import { css } from "@/styled-system/css";

/**
 * 管理画面の入力欄の枠（.la-field）。ラベル・※必須・補足・欄のそばのエラーを並べる。
 *
 * 入力要素は children に 1 つだけ置く。id・aria-invalid・aria-describedby は
 * FormField が子に付ける（呼び出し側では付けない）。aria-describedby は
 * 表示しているエラーと補足の id だけを指す
 */
export function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  children,
}: {
  /** 入力要素の id。補足とエラーの id はここから作る */
  id: string;
  label: string;
  required?: boolean;
  /** 条件や使い道（プレースホルダーではなくここに書く） */
  hint?: React.ReactNode;
  error?: string;
  /** 入力要素 1 つ（Input / Textarea など） */
  children: React.ReactElement;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [error ? errorId : null, hint ? hintId : null]
      .filter((v) => v !== null)
      .join(" ") || undefined;
  return (
    <div
      className={css({
        display: "flex",
        minW: "0",
        flexDirection: "column",
        gap: "1",
      })}
    >
      <Label htmlFor={id} variant="field">
        {label}
        {required && (
          <span
            className={css({
              fontWeight: "medium",
              color: "wine",
              fontSize: "xs",
            })}
          >
            ※必須
          </span>
        )}
      </Label>
      <Slot
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      >
        {children}
      </Slot>
      {error && <FieldError id={errorId}>{error}</FieldError>}
      {hint && (
        <p id={hintId} className={css({ color: "ink2", fontSize: "xs" })}>
          {hint}
        </p>
      )}
    </div>
  );
}
