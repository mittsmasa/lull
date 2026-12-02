"use client";

import { createContext, useContext } from "react";
import type {
  CameraErrorKind,
  DeviceCheckIn,
  GroupNotice,
  PayQrState,
  ReceptionUi,
} from "@/lib/reception";
import type { ReceptionClock, ScanError } from "./use-reception-commands";

/**
 * Storybook・動作確認で受付の画面を途中の状態から始めるための初期値。
 * 本番の props には出さず、ReceptionPresetProvider で包んだときだけ効く。
 * 開く招待（group.invitationId）は一覧（roster）に無いと画面が投げる。
 * この端末の記録は一覧と突き合わせて出すので、一覧と食い違う分は出ない
 */
export type ReceptionPreset = {
  left?: ReceptionUi["left"];
  group?: { invitationId: string; notice?: GroupNotice; pay?: PayQrState };
  checkIns?: DeviceCheckIn[];
  scanError?: ScanError;
  cameraError?: CameraErrorKind;
  query?: string;
  /** 時刻と識別子を固定する */
  clock?: ReceptionClock;
};

const ReceptionPresetContext = createContext<ReceptionPreset | null>(null);

export function ReceptionPresetProvider({
  preset,
  children,
}: {
  preset: ReceptionPreset;
  children: React.ReactNode;
}) {
  return (
    <ReceptionPresetContext.Provider value={preset}>
      {children}
    </ReceptionPresetContext.Provider>
  );
}

export function useReceptionPreset(): ReceptionPreset | null {
  return useContext(ReceptionPresetContext);
}
