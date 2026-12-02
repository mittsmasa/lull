import { SkeletonBlock } from "@/app/_components/skeleton";

/** 招待状の読み込み中。スピナーで埋めず、帯とパネルの骨格を先に出す */
export function InvitationSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="招待状を読み込んでいます">
      <div className="flex flex-col gap-3 bg-wine px-6 pt-8 pb-[62px] lg:px-16 lg:py-7">
        <span className="block h-3 w-40 rounded-sm bg-ticket/25 motion-safe:animate-pulse" />
        <span className="block h-14 w-3/4 rounded-sm bg-ticket/25 motion-safe:animate-pulse lg:h-20 lg:w-1/2" />
      </div>
      <div className="relative -mt-11 px-[22px] lg:ml-auto lg:w-[464px] lg:px-16">
        <div className="flex flex-col gap-3 rounded-lg bg-ticket p-[18px] shadow-[0_2px_0_rgba(43,34,32,0.12)]">
          <SkeletonBlock className="h-5 w-1/2 bg-rule" />
          <SkeletonBlock className="w-5/6 bg-rule/60" />
          <SkeletonBlock className="w-2/3 bg-rule/60" />
          <SkeletonBlock className="mt-1 h-[46px] rounded-md bg-rule/60" />
        </div>
      </div>
    </div>
  );
}
