import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** サーバーの描画と hydration の間は false。document.body に描くものを待たせる */
export function useMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
