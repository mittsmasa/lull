import { unstable_rethrow } from "next/navigation";

/**
 * Server Action を呼んだ結果。
 * sent が false なら、通信が切れるなどして action の戻り値を受け取れなかった
 * （サーバーで処理が済んでいる場合もある）。戻り値は sent を確かめてから読む
 */
export type ActionOutcome<T> = { sent: true; result: T } | { sent: false };

/** 戻り値を受け取れなかったときの文。操作に合わせた文があるならそちらを出す */
export const ACTION_UNSENT_MESSAGE =
  "通信できませんでした。電波のよい場所で、もう一度お試しください。";

/**
 * クライアントから Server Action を呼ぶ唯一の入口（lint の lull/call-action が見張る）。
 * action が失敗の値を返すのとは別に、通信切れは reject で届く。受け止めないと
 * 入力ごと error.tsx に替わるので、ここで値に直す。
 * redirect / notFound も reject で届くが、これは失敗ではないので Next.js に渡す
 */
export async function callAction<T>(
  run: () => Promise<T>,
): Promise<ActionOutcome<T>> {
  try {
    return { sent: true, result: await run() };
  } catch (error) {
    unstable_rethrow(error);
    console.error("Failed to call a server action:", error);
    return { sent: false };
  }
}
