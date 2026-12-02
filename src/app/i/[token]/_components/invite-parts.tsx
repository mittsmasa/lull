import { HandArt } from "@/components/lull/hand-art";
import { cn } from "@/lib/utils";
import { type BandTitleScale, bandTitleSizes } from "./band-title";

/**
 * 招待状側（.lv-*）の小さな部品。招待状のページだけで使う。
 * 寸法はキャンバスの lull-invite.css に合わせる。
 */

/** 小さなラベル（.lv-tab） */
export function InviteTab({
  tone = "solid",
  className,
  children,
}: {
  tone?: "solid" | "line" | "mute" | "card";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center self-start whitespace-nowrap px-2 font-num text-[10px] uppercase tracking-[0.08em]",
        tone === "solid" && "bg-wine text-ticket",
        tone === "line" && "text-wine shadow-[inset_0_0_0_1.5px_var(--l-wine)]",
        tone === "mute" && "text-ink2 shadow-[inset_0_0_0_1px_var(--l-line)]",
        tone === "card" && "bg-ticket text-wine",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** 招待状のページ全体の地 */
export function InviteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper pb-[max(2.5rem,env(safe-area-inset-bottom))] text-ink text-sm leading-[1.6]">
      {children}
    </div>
  );
}

/**
 * ワインの帯（招待状の頭）。大きな文字は会の名前（U4）。
 * tall は帯の下に半券やパネルを重ねる画面、short は重ねない画面
 */
export function InviteBand({
  eyebrow,
  title,
  sub,
  height = "tall",
  scale = "large",
  art = true,
}: {
  eyebrow?: React.ReactNode;
  title: string;
  sub?: React.ReactNode;
  height?: "tall" | "short";
  scale?: BandTitleScale;
  art?: boolean;
}) {
  const size = bandTitleSizes(title, scale);
  return (
    <header
      className={cn(
        "relative flex flex-col gap-1.5 bg-wine px-6 pt-8 text-ticket",
        height === "tall" ? "pb-[62px]" : "pb-7",
        "lg:flex-row lg:items-end lg:justify-between lg:gap-10 lg:px-16 lg:py-7",
      )}
    >
      <div className="relative z-[1] flex min-w-0 flex-col gap-1.5">
        {eyebrow && (
          <div className="pr-28 font-num text-[11px] tracking-[0.12em] lg:pr-0 lg:text-xs">
            {eyebrow}
          </div>
        )}
        <h1
          className="font-cond text-(length:--band-m) leading-[0.95] [overflow-wrap:anywhere] [word-break:auto-phrase] lg:text-(length:--band-pc)"
          style={
            {
              "--band-m": `${size.mobile}px`,
              "--band-pc": `${size.pc}px`,
            } as React.CSSProperties
          }
        >
          {title}
        </h1>
        {sub && <div className="font-bold text-[15px] lg:text-lg">{sub}</div>}
      </div>
      {art && (
        <>
          <HandArt
            art="cheers"
            rim
            foam
            sparks
            moon
            width={120}
            className={cn(
              "absolute top-[18px] right-2.5 lg:hidden",
              // 会の名前が折り返すと線画と重なって読みにくい。モバイルでは出さない
              !size.mobileOneLine && "hidden",
            )}
          />
          <HandArt
            art="cheers"
            rim
            foam
            sparks
            moon
            width={180}
            strokeWidth={1.6}
            className="hidden shrink-0 lg:block"
          />
        </>
      )}
    </header>
  );
}

/**
 * 帯の下の本文。モバイルは aside（パネル・半券）を帯に重ねて先に、main をその下に。
 * PC は main を左、aside を右に並べ、aside を帯に少し重ねる
 */
export function InviteBody({
  aside,
  main,
  lift = true,
  asideWidth = 400,
  mainFirstOnMobile = false,
}: {
  aside: React.ReactNode;
  main?: React.ReactNode;
  lift?: boolean;
  asideWidth?: number;
  /** モバイルで main を先に出す（終演後など、帯に重ねない画面） */
  mainFirstOnMobile?: boolean;
}) {
  return (
    <div
      className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_var(--aside)] lg:items-start lg:gap-12 lg:px-16 lg:py-10"
      style={{ "--aside": `${asideWidth}px` } as React.CSSProperties}
    >
      <div
        className={cn(
          "relative z-[1] flex flex-col gap-4 px-[22px] lg:col-start-2 lg:row-start-1 lg:px-0",
          lift ? "-mt-11 lg:-mt-20" : "pt-5 lg:pt-0",
          mainFirstOnMobile && "order-2 lg:order-none",
        )}
      >
        {aside}
      </div>
      {main && (
        <div className="flex min-w-0 flex-col gap-3.5 px-[22px] pt-5 lg:col-start-1 lg:row-start-1 lg:p-0">
          {main}
        </div>
      )}
    </div>
  );
}

/** 券の地のパネル（.lv-panel） */
export function InvitePanel({
  raised = false,
  className,
  children,
  ...props
}: React.ComponentProps<"section"> & { raised?: boolean }) {
  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-lg bg-ticket p-[18px]",
        raised && "shadow-[0_2px_0_rgba(43,34,32,0.12)] lg:p-[22px]",
        className,
      )}
      {...props}
    >
      {children}
    </section>
  );
}

/** パネル内の「見出し ・ 値」の行（.lv-row.lv-sp） */
export function InviteRow({
  label,
  children,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", className)}>
      <span className="shrink-0 text-[13px] text-ink2">{label}</span>
      <span className="min-w-0 text-right text-[13px]">{children}</span>
    </div>
  );
}

/** 点線の区切り（.lv-dot） */
export const dottedTop = "border-t-[1.5px] border-dotted border-rule pt-3";

/** Google マップの検索 URL。地図は持たず、慣れた地図アプリへ渡す */
export function mapUrl(venue: string, address: string | null): string {
  const query = address ? `${venue} ${address}` : venue;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function MapLink({
  venue,
  address,
  children = "地図",
}: {
  venue: string;
  address: string | null;
  children?: React.ReactNode;
}) {
  return (
    <a
      href={mapUrl(venue, address)}
      target="_blank"
      rel="noopener noreferrer"
      className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
    >
      {children}
    </a>
  );
}

/** 文中のリンク（.lv-link）。Link や button に当てる */
export const inviteLinkClass =
  "whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wine";
