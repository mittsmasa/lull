import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TopEntry } from "@/app/_components/top-entry";
import { Bone, LoadingRegion } from "@/components/lull/skeleton";
import { getSessionForRender, validateReturnTo } from "@/lib/session";

/** M0 サインイン / G5 トップの招待状への導線 */
export default function Page(props: PageProps<"/">) {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <main className="mx-auto flex min-h-dvh max-w-[1280px] flex-col gap-[18px] px-7 pt-14 pb-[max(2rem,env(safe-area-inset-bottom))] lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:items-center lg:gap-16 lg:p-20">
        <div className="flex flex-col gap-[18px]">
          <h1 className="font-cond text-[88px] text-wine leading-[0.85] lg:text-[180px] lg:leading-[0.82]">
            Lull
          </h1>
          <p className="font-bold text-lg leading-[1.5] lg:text-[22px]">
            発表会の招待、座席、
            <br className="lg:hidden" />
            当日の受付をひとつに。
          </p>
        </div>
        <Suspense fallback={<TopEntrySkeleton />}>
          <SignInGate searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function SignInGate({
  searchParams,
}: Pick<PageProps<"/">, "searchParams">) {
  const session = await getSessionForRender();
  const { returnTo } = await searchParams;
  const callbackURL = validateReturnTo(returnTo);

  if (session) {
    redirect(callbackURL);
  }

  return <TopEntry callbackURL={callbackURL} />;
}

/** 入口の骨格。招待状の券が無いとき（いちばん多い形）の TopEntry と同じ並び */
function TopEntrySkeleton() {
  return (
    <LoadingRegion
      subject="ログイン画面"
      className="flex flex-1 flex-col gap-[18px] lg:flex-none"
    >
      <div className="flex flex-col gap-1.5 lg:hidden">
        {["w-56", "w-52", "w-48"].map((w) => (
          <div key={w} className="flex min-h-6 items-center gap-2.5">
            <Bone className="h-[22px] w-11 rounded-full" />
            <Bone className={`h-3 ${w}`} />
          </div>
        ))}
      </div>
      <div className="mt-auto flex flex-col gap-2 lg:mt-0 lg:gap-3.5 lg:rounded-[10px] lg:bg-ticket lg:p-7">
        <Bone className="hidden h-7 w-40 lg:block" />
        <Bone className="h-14 w-full rounded-md" />
        <div className="flex flex-col gap-2">
          <Bone className="h-3 w-full" />
          <Bone className="h-3 w-1/3" />
        </div>
      </div>
    </LoadingRegion>
  );
}
