import { SideNav, TabBar, TopBar } from "./event-nav";
import { loadEventNav } from "./event-nav-data";

/**
 * layout から Suspense の中で呼ぶ、ナビの 1 部品。データは loadEventNav（React cache）で共有する。
 */
export async function NavPart({
  params,
  part,
}: {
  params: Promise<{ eventId: string }>;
  part: "side" | "top" | "tab";
}) {
  const { eventId } = await params;
  const nav = await loadEventNav(eventId);
  if (part === "side") return <SideNav nav={nav} />;
  if (part === "top") return <TopBar nav={nav} />;
  return <TabBar nav={nav} />;
}
