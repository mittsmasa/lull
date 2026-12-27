import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TopEntry } from "@/app/_components/top-entry";
import { Bone, LoadingRegion } from "@/components/lull/skeleton";
import { getSessionForRender, validateReturnTo } from "@/lib/session";
import { css } from "@/styled-system/css";

/** M0 サインイン / G5 トップの招待状への導線 */
export default function Page(props: PageProps<"/">) {
  return (
    <div className={css({ minH: "100dvh", bg: "paper", color: "ink" })}>
      <main
        className={css({
          mx: "auto",
          display: { base: "flex", lg: "grid" },
          minH: "100dvh",
          maxW: "1280px",
          flexDirection: "column",
          gap: { base: "18px", lg: "16" },
          px: "7",
          pt: "14",
          pb: "max(2rem, env(safe-area-inset-bottom))",
          gridTemplateColumns: { lg: "minmax(0, 1fr) 440px" },
          alignItems: { lg: "center" },
          p: { lg: "20" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "18px",
          })}
        >
          <h1
            className={css({
              textStyle: "cond",
              fontSize: { base: "88px", lg: "180px" },
              color: "wine",
              lineHeight: { base: "0.85", lg: "0.82" },
            })}
          >
            Lull
          </h1>
          <p
            className={css({
              fontWeight: "bold",
              fontSize: { base: "lg", lg: "22px" },
              lineHeight: "1.5",
            })}
          >
            発表会の招待、座席、
            <br className={css({ display: { lg: "none" } })} />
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
      css={css.raw({
        display: "flex",
        flex: { base: "1", lg: "none" },
        flexDirection: "column",
        gap: "18px",
      })}
    >
      <div
        className={css({
          display: { base: "flex", lg: "none" },
          flexDirection: "column",
          gap: "1.5",
        })}
      >
        {[
          { key: "a", w: css.raw({ w: "56" }) },
          { key: "b", w: css.raw({ w: "52" }) },
          { key: "c", w: css.raw({ w: "48" }) },
        ].map(({ key, w }) => (
          <div
            key={key}
            className={css({
              display: "flex",
              minH: "6",
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <Bone css={css.raw({ h: "22px", w: "11", borderRadius: "full" })} />
            <Bone css={css.raw({ h: "3" }, w)} />
          </div>
        ))}
      </div>
      <div
        className={css({
          mt: { base: "auto", lg: "0" },
          display: "flex",
          flexDirection: "column",
          gap: { base: "2", lg: "3.5" },
          borderRadius: { lg: "10px" },
          bg: { lg: "ticket" },
          p: { lg: "7" },
        })}
      >
        <Bone
          css={css.raw({
            display: { base: "none", lg: "block" },
            h: "7",
            w: "40",
          })}
        />
        <Bone css={css.raw({ h: "14", w: "full", borderRadius: "md" })} />
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "2",
          })}
        >
          <Bone css={css.raw({ h: "3", w: "full" })} />
          <Bone css={css.raw({ h: "3", w: "33.3333%" })} />
        </div>
      </div>
    </LoadingRegion>
  );
}
