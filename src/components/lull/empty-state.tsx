import { cn } from "@/lib/utils";

/**
 * 空の状態（.la-empty）。「何もありません」で終わらせず、理由と次の操作を置く。
 * 文言の型: 0 件は「{対象}はありません。」、検索 0 件は「該当する{対象}はありません。別の条件を試してください。」
 */
export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-2.5 px-5 py-7 text-ink",
        className,
      )}
    >
      <p className="font-bold text-base">{title}</p>
      {description && <p className="text-[13px] text-ink2">{description}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
