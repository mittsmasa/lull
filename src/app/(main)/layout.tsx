/**
 * ログイン後の画面。共通のヘッダーは持たない。
 * イベント一覧・作成は自前の上部バー、イベント内は `events/[eventId]/(app)/layout.tsx` の枠を使う。各画面が自分の <main> を持つ。
 */
export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
