import { Bone, LoadingRegion } from "@/components/lull/skeleton";

/** 招待状の読み込み中。スピナーで埋めず、帯とパネルの骨格を先に出す */
export function InvitationSkeleton() {
  return (
    <LoadingRegion subject="招待状">
      <div className="flex flex-col gap-3 bg-wine px-6 pt-8 pb-[62px] lg:px-16 lg:py-7">
        <span className="block h-3 w-40 rounded bg-ticket/25 motion-safe:animate-pulse" />
        <span className="block h-14 w-3/4 rounded bg-ticket/25 motion-safe:animate-pulse lg:h-20 lg:w-1/2" />
      </div>
      <div className="relative -mt-11 px-[22px] lg:ml-auto lg:w-[464px] lg:px-16">
        <div className="flex flex-col gap-3 rounded-lg bg-ticket p-[18px] shadow-[0_2px_0_rgba(43,34,32,0.12)]">
          <Bone className="h-5 w-1/2" />
          <Bone className="w-5/6" />
          <Bone className="w-2/3" />
          <Bone className="mt-1 h-[46px] w-full rounded-md" />
        </div>
      </div>
    </LoadingRegion>
  );
}
