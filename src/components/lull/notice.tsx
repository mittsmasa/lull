import { cn } from "@/lib/utils";

/**
 * 知らせ。
 * - alert: 利用者が直す・判断すること。ワインの枠と「!」と文言のセットで、色だけに頼らない
 * - info: 補足。券の地に墨2
 */
export function Notice({
  tone = "alert",
  title,
  children,
  className,
  live = false,
}: {
  tone?: "alert" | "info";
  /** 太字のひとこと（何が起きたか） */
  title?: React.ReactNode;
  /** 次に何をするか */
  children?: React.ReactNode;
  className?: string;
  /** 操作の結果として現れるときは true（読み上げる） */
  live?: boolean;
}) {
  if (tone === "info") {
    return (
      <div
        role={live ? "status" : undefined}
        className={cn(
          "rounded-lg bg-ticket px-3.5 py-3 text-[13px] text-ink2",
          className,
        )}
      >
        {title && <p className="font-bold text-ink">{title}</p>}
        {children}
      </div>
    );
  }
  return (
    <div
      role={live ? "alert" : undefined}
      className={cn(
        "grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 gap-y-1 rounded-lg border-2 border-wine bg-ticket px-3.5 py-3 text-[13px] text-ink",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="row-span-2 flex size-[22px] items-center justify-center rounded-full bg-wine font-extrabold text-[13px] text-ticket"
      >
        !
      </span>
      {title && <p className="font-bold text-wine">{title}</p>}
      {children && <div className="col-start-2">{children}</div>}
    </div>
  );
}

/** 入力欄の下に出すエラー（.la-err） */
export function FieldError({
  id,
  children,
}: {
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-[13px] text-wine">
      <span
        aria-hidden="true"
        className="mt-px flex size-[18px] flex-none items-center justify-center rounded-full bg-wine font-extrabold text-[11px] text-ticket"
      >
        !
      </span>
      <span>{children}</span>
    </p>
  );
}
