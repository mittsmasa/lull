import { Bone, LoadingRegion } from "@/components/lull/skeleton";
import { cn } from "@/lib/utils";

/**
 * M5〜M7 の画面の共通の枠。モバイルは上部バー（イベント名）の下に画面名と主操作を 1 行で、
 * PC は欧文の小見出し・画面名・主操作を並べる
 */

/** 欧文の小見出し（.la-eyebrow） */
export const eyebrowClass = "font-cond text-[15px] text-wine tracking-[0.04em]";

/** 作業面（.la-surface）。PC は本文が券の地なので紙の地にする */
export const surfaceClass = "rounded-[10px] bg-ticket md:bg-paper";

/** 画面の本文の枠（左右の余白と、PC の上下の余白） */
export function PageBody({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-[18px] pb-6 md:gap-[18px] md:px-8 md:py-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PageHead({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  /** 主操作（出演者を招く・演目を追加・招待を作る） */
  action?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 md:items-end">
      <div className="flex flex-col gap-1">
        <span className={cn(eyebrowClass, "hidden md:block")}>{eyebrow}</span>
        <h1 className="font-bold text-[17px] leading-snug md:text-[22px]">
          {title}
        </h1>
      </div>
      {action && <div className="flex items-center gap-3">{action}</div>}
    </div>
  );
}

/** 読み込み中の骨格（見出し・1 行・一覧） */
export function PageSkeletonBody({
  subject,
  rows = 5,
}: {
  /** 読み込んでいるもの（「演目」「招待」など） */
  subject: string;
  rows?: number;
}) {
  return (
    <LoadingRegion subject={subject}>
      <PageBody>
        <div className="flex min-h-12 items-center justify-between">
          <Bone className="h-6 w-28" />
          <Bone className="h-9 w-28 rounded-md" />
        </div>
        <div className={cn(surfaceClass, "flex flex-col gap-0 px-3.5 py-1")}>
          {Array.from({ length: rows }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: 骨格の行は並びだけで区別する
              key={i}
              className="flex min-h-[52px] items-center border-rule border-b border-dotted last:border-b-0"
            >
              <Bone className="w-1/2" />
            </span>
          ))}
        </div>
      </PageBody>
    </LoadingRegion>
  );
}
