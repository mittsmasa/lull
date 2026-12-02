import Link from "next/link";
import { Fragment } from "react";
import { HandArt } from "@/components/lull/hand-art";
import { Bone, LoadingRegion } from "@/components/lull/skeleton";
import { Button } from "@/components/ui/button";
import { formatDateJa } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * 出演者の参加ページ（P1）の部品。寸法はキャンバスの lull-invite.css（.lv-*）に合わせる。
 * このページだけで使う。
 */

/** ページ全体の地（紙） */
export function JoinShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper pb-[max(2.5rem,env(safe-area-inset-bottom))] text-ink text-sm leading-[1.6]">
      {children}
    </div>
  );
}

/**
 * ワインの帯。大きな文字は画面ごとの固定の言葉「On stage」、その下に会の名前。
 * - tall: 未ログイン。帯の下に半券を重ねる
 * - short: ログイン済み。帯の下にパネルを重ねる
 * - closed: 発表会が終了。帯に何も重ねない
 */
export function JoinBand({
  eventName,
  eyebrow,
  variant,
}: {
  eventName: string;
  /** 配列なら「・」でつなぎ、要素の途中では折り返さない */
  eyebrow?: string | readonly string[];
  variant: "tall" | "short" | "closed";
}) {
  const eyebrowParts = typeof eyebrow === "string" ? [eyebrow] : eyebrow;
  return (
    <header
      className={cn(
        "relative flex flex-col gap-1.5 bg-wine px-6 pt-[max(2rem,env(safe-area-inset-top))] text-ticket",
        variant === "tall" && "pb-[62px]",
        variant === "short" && "pb-[54px]",
        variant === "closed" && "pb-7",
        "lg:flex-row lg:items-end lg:justify-between lg:gap-10 lg:px-16 lg:py-7",
      )}
    >
      <div className="relative z-[1] flex min-w-0 flex-col gap-1.5 lg:gap-1">
        {eyebrowParts && eyebrowParts.length > 0 && (
          <p
            className={cn(
              "font-num text-[11px] tracking-[0.12em] lg:text-xs",
              // 右上の線画に重ならないように
              variant !== "closed" && "pr-28 lg:pr-0",
            )}
          >
            {eyebrowParts.map((part, i) => (
              <Fragment key={part}>
                {i > 0 && " ・ "}
                {/* 「森 由紀さんから」が「から」だけ次の行に落ちないように */}
                <span className="inline-block">{part}</span>
              </Fragment>
            ))}
          </p>
        )}
        <p
          className={cn(
            "font-cond",
            variant === "tall" && "text-[76px] lg:text-[96px]",
            variant === "short" && "text-[56px] lg:text-[72px]",
            variant === "closed" && "text-[52px] lg:text-[72px]",
          )}
        >
          On stage
        </p>
        <h1
          className={cn(
            "font-bold [overflow-wrap:anywhere]",
            variant === "tall"
              ? "text-[15px] lg:text-lg"
              : "text-sm lg:text-base",
          )}
        >
          {eventName}
        </h1>
      </div>
      {variant === "tall" && (
        <>
          <HandArt
            art="piano"
            pedal
            lid
            width={110}
            strokeWidth={1.7}
            className="absolute top-[18px] right-3 lg:hidden"
          />
          <HandArt
            art="piano"
            pedal
            lid
            width={170}
            strokeWidth={1.4}
            className="hidden shrink-0 lg:block"
          />
        </>
      )}
      {variant === "short" && (
        <HandArt
          art="piano"
          pedal
          lid
          width={70}
          strokeWidth={2}
          className="absolute top-[18px] right-4 lg:static lg:shrink-0"
        />
      )}
    </header>
  );
}

/** 帯の下に重ねる本文。PC では中央に寄せる */
export function JoinOver({
  width,
  children,
}: {
  /** PC の幅。半券は 540、パネルは 440 */
  width: "ticket" | "panel";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative z-[1] -mt-11 flex flex-col gap-4 px-[22px]",
        "lg:mx-auto lg:px-0",
        width === "ticket" ? "lg:-mt-10 lg:w-[540px]" : "lg:-mt-6 lg:w-[440px]",
      )}
    >
      {children}
    </div>
  );
}

/** 半券の見出し（.lv-tab）と値 */
export function JoinTicketField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="inline-flex h-5 items-center self-start whitespace-nowrap bg-wine px-2 font-num text-[10px] text-ticket uppercase tracking-[0.08em]">
        {label}
      </span>
      {children}
    </div>
  );
}

/**
 * 開けない状態（使用済み・無効・期限切れ）の本文。
 * 何が起きたか / なぜか / 次にどこへ行けるか（トップへ）を出す。
 * モバイルは紙の上にそのまま、PC は中央のカードにまとめる
 */
export function JoinUnavailable({
  tab,
  title,
  children,
  afterBand = false,
}: {
  /** 帯が無い画面の小さなラベル（Already used など） */
  tab?: string;
  title: string;
  children: React.ReactNode;
  /** 帯の下に置く（期限切れ） */
  afterBand?: boolean;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-3 px-6",
        afterBand ? "px-[22px] pt-6" : "pt-14",
        "lg:mx-auto lg:w-[440px] lg:rounded-lg lg:bg-ticket lg:p-[22px] lg:shadow-[0_2px_0_rgba(43,34,32,0.12)]",
        afterBand ? "lg:mt-10" : "lg:mt-24",
      )}
    >
      {tab && (
        <span className="inline-flex h-5 items-center self-start whitespace-nowrap px-2 font-num text-[10px] text-ink2 uppercase tracking-[0.08em] shadow-[inset_0_0_0_1px_var(--l-line)]">
          {tab}
        </span>
      )}
      {afterBand ? (
        <h2 className="font-bold text-lg">{title}</h2>
      ) : (
        <h1 className="font-bold text-lg">{title}</h1>
      )}
      <p className="text-[13px] text-ink2">{children}</p>
      <Button asChild variant="outline" size="tall" className="self-start">
        <Link href="/">トップへ</Link>
      </Button>
    </section>
  );
}

/** 無効なリンク（取り消し・存在しない） */
export function JoinInvalid() {
  return (
    <JoinUnavailable tab="Invalid link" title="この招待リンクは無効です">
      リンクが取り消されたか、URL
      が途中で切れています。主催者に確認してください。
    </JoinUnavailable>
  );
}

/** 別の人が使ったリンク */
export function JoinUsed() {
  return (
    <JoinUnavailable
      tab="Already used"
      title="この招待リンクはすでに使われています"
    >
      招待リンクは 1 人につき 1
      本です。参加したい場合は、主催者に新しいリンクを頼んでください。
    </JoinUnavailable>
  );
}

/** 発表会が終わったあとのリンク */
export function JoinExpired({
  eventName,
  startDatetime,
}: {
  eventName: string;
  startDatetime: string;
}) {
  return (
    <>
      <JoinBand variant="closed" eyebrow="CLOSED" eventName={eventName} />
      <JoinUnavailable title="この招待リンクは期限切れです" afterBand>
        発表会は {formatDateJa(startDatetime)} に終わりました。
      </JoinUnavailable>
    </>
  );
}

/** 読み込み中。帯の形と、重なるパネルの骨格だけ先に出す */
export function JoinSkeleton() {
  return (
    <LoadingRegion subject="出演者の招待">
      <div className="h-[200px] bg-wine lg:h-[170px]" />
      <JoinOver width="ticket">
        <div className="flex flex-col gap-3 rounded-md bg-ticket px-4 py-3.5 shadow-[0_2px_0_rgba(43,34,32,0.12)]">
          <Bone className="w-1/3" />
          <Bone className="w-2/3" />
          <Bone className="mt-2 h-[46px] w-full rounded-md" />
        </div>
        <Bone className="h-[46px] w-full rounded-md" />
      </JoinOver>
    </LoadingRegion>
  );
}
