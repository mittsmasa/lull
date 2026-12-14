"use client";

import { useMemo } from "react";
import { callAction } from "@/lib/call-action";
import {
  checkInvitationPayment,
  createOnsiteCheckoutSession,
  lookupInvitationByToken,
  performBulkCheckIn,
  performCheckIn,
  receiveOnsitePayment,
  undoCheckIn,
} from "../_actions";
import { QrScanner } from "./qr-scanner";
import type { ReceptionActions } from "./reception-actions";
import { ReceptionScreen, type ReceptionScreenProps } from "./reception-screen";

/** 受付の画面に、この会の eventId を束ねたサーバー action と実カメラを渡す */
export function ReceptionClient(
  props: Omit<ReceptionScreenProps, "actions" | "renderCamera">,
) {
  const eventId = props.event.id;
  const actions = useMemo<ReceptionActions>(
    () => ({
      lookup: (token) =>
        callAction(() => lookupInvitationByToken(eventId, token)),
      checkIn: (id, type, targetId) =>
        callAction(() => performCheckIn(eventId, id, type, targetId)),
      bulkCheckIn: (id) => callAction(() => performBulkCheckIn(eventId, id)),
      undoCheckIn: (id, type, targetId) =>
        callAction(() => undoCheckIn(eventId, id, type, targetId)),
      createCheckout: (id) =>
        callAction(() => createOnsiteCheckoutSession(eventId, id)),
      checkPayment: (id) =>
        callAction(() => checkInvitationPayment(eventId, id)),
      receivePayment: (id) =>
        callAction(() => receiveOnsitePayment(eventId, id)),
    }),
    [eventId],
  );
  return (
    <ReceptionScreen
      {...props}
      actions={actions}
      renderCamera={(camera) => <QrScanner {...camera} />}
    />
  );
}
