import { FieldError } from "@/components/lull/notice";
import { Label } from "@/components/ui/label";

/**
 * 管理画面の入力欄の枠（.la-field）。ラベル・※必須・補足・欄のそばのエラーを並べる。
 * 入力要素は children に置き、id と aria-describedby は呼び出し側で fieldIds から付ける。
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
  children: React.ReactNode;
}) {
  const ids = fieldIds(id);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id} className="gap-1 leading-normal">
        {label}
        {required && (
          <span className="font-medium text-wine text-xs">※必須</span>
        )}
      </Label>
      {children}
      {error && <FieldError id={ids.error}>{error}</FieldError>}
      {hint && (
        <p id={ids.hint} className="text-ink2 text-xs">
          {hint}
        </p>
      )}
    </div>
  );
}

/** 入力要素に付ける aria の id。エラーがあるときだけエラーの id を含める */
export function fieldIds(id: string) {
  return { hint: `${id}-hint`, error: `${id}-error` };
}

export function describedBy(
  id: string,
  { hint, error }: { hint?: boolean; error?: string },
): string | undefined {
  const ids = fieldIds(id);
  const list = [error ? ids.error : null, hint ? ids.hint : null].filter(
    Boolean,
  );
  return list.length > 0 ? list.join(" ") : undefined;
}
