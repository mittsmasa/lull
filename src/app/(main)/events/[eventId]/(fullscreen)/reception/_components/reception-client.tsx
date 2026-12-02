"use client";

import { useMemo } from "react";
import {
  createOnsiteCheckoutSession,
  getInvitationPaymentStatus,
  lookupInvitationByToken,
  performBulkCheckIn,
  performCheckIn,
  recordOnsitePayment,
  undoCheckIn,
} from "../_actions";
import { QrScanner } from "./qr-scanner";
import type { ReceptionActions } from "./reception-actions";
import { ReceptionScreen, type ReceptionScreenProps } from "./reception-screen";

/** 受付の画面に、この会の eventId を束ねたサーバー action と実カメラを渡す */
export function ReceptionClient(
  props: Omit<ReceptionScreenProps, "actions" | "renderCamera" | "initial">,
) {
  const eventId = props.event.id;
  const actions = useMemo<ReceptionActions>(
    () => ({
      lookup: (token) => lookupInvitationByToken(eventId, token),
      checkIn: (id, type, targetId) =>
        performCheckIn(eventId, id, type, targetId),
      bulkCheckIn: (id) => performBulkCheckIn(eventId, id),
      undo: (id, type, targetId) => undoCheckIn(eventId, id, type, targetId),
      createCheckout: (id) => createOnsiteCheckoutSession(eventId, id),
      paymentStatus: (id) => getInvitationPaymentStatus(eventId, id),
      recordPayment: (id) => recordOnsitePayment(eventId, id),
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
