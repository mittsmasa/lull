import type { NextConfig } from "next";

// preview 判定は `src/lib/env.ts` と同じ式を直接書く。
// env.ts を import すると定数伝播に頼る形になり、Turbopack の
// resolveAlias 切替や dead-branch DCE が効かなくなる恐れがあるため、
// ここは literal 参照のまま維持する。
const isPreview = process.env.NEXT_PUBLIC_VERCEL_ENV === "preview";
const stubPath = "./src/lib/emulate-stub.ts";

const baseConfig: NextConfig = {
  // next dev が CLAUDE.md / AGENTS.md に agent 向けブロックを自動追記するのを止める。
  // 手で管理しているファイルなので、起動のたびに差分が出ると困る。
  agentRules: false,
  cacheComponents: true,
  // cacheComponents を立てて未指定にすると warning が出るため明示する。
  partialPrefetching: true,
  // 管理画面の URL をデザインのルート表に合わせて変えた。旧 URL のブックマークを
  // 新 URL へ送る（permanent: true は 308）
  async redirects() {
    return [
      { source: "/dashboard", destination: "/events", permanent: true },
      {
        source: "/events/:eventId/members",
        destination: "/events/:eventId/performers",
        permanent: true,
      },
      {
        source: "/events/:eventId/programs",
        destination: "/events/:eventId/program",
        permanent: true,
      },
      {
        source: "/events/:eventId/checkin",
        destination: "/events/:eventId/reception",
        permanent: true,
      },
    ];
  },
  turbopack: {
    resolveAlias: isPreview
      ? {}
      : {
          "@emulators/adapter-next": stubPath,
          "@emulators/google": stubPath,
        },
  },
  ...(isPreview
    ? {}
    : {
        outputFileTracingExcludes: {
          "**/*": ["node_modules/@emulators/**"],
        },
      }),
};

export default async function config(): Promise<NextConfig> {
  if (!isPreview) return baseConfig;
  const { withEmulate } = await import("@emulators/adapter-next");
  return withEmulate(baseConfig);
}
