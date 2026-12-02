"use client";

import { useMemo } from "react";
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
      lookup: (token) => lookupInvitationByToken(eventId, token),
      checkIn: (id, type, targetId) =>
        performCheckIn(eventId, id, type, targetId),
      bulkCheckIn: (id) => performBulkCheckIn(eventId, id),
      undoCheckIn: (id, type, targetId) =>
        undoCheckIn(eventId, id, type, targetId),
      createCheckout: (id) => createOnsiteCheckoutSession(eventId, id),
      checkPayment: (id) => checkInvitationPayment(eventId, id),
      receivePayment: (id) => receiveOnsitePayment(eventId, id),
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
