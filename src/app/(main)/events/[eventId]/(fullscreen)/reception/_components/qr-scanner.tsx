"use client";

import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { useEffect, useId, useRef } from "react";
import { type CameraErrorKind, classifyCameraError } from "@/lib/reception";
import { css } from "@/styled-system/css";

/**
 * カメラで QR を読み続ける。読めるたびに onScan を呼び、止めない（連続読み取り）。
 * 同じ QR を毎フレーム読むので、二重記録よけは呼び出し側（passScanGate）で行う。
 * 起動し直すときは呼び出し側で key を替える。
 */
export function QrScanner({
  onScan,
  onError,
}: {
  onScan: (decodedText: string) => void;
  onError: (kind: CameraErrorKind) => void;
}) {
  const elementId = `qr-scanner-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const onScanRef = useRef(onScan);
  const onErrorRef = useRef(onError);
  onScanRef.current = onScan;
  onErrorRef.current = onError;

  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      onErrorRef.current("unsupported");
      return;
    }
    let cancelled = false;
    const scanner = new Html5Qrcode(elementId, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      verbose: false,
    });

    const started = scanner
      .start(
        { facingMode: "environment" },
        { fps: 10 },
        (decodedText) => onScanRef.current(decodedText),
        () => {},
      )
      .then(() => true)
      .catch((err: unknown) => {
        if (!cancelled) onErrorRef.current(classifyCameraError(err));
        return false;
      });

    return () => {
      cancelled = true;
      // start() の完了を待ってから止める（play() interrupted を避ける）
      void started.then(() => {
        const state = scanner.getState();
        // 2 = SCANNING, 3 = PAUSED
        if (state === 2 || state === 3) {
          scanner
            .stop()
            .then(() => scanner.clear())
            .catch(() => {});
        } else {
          try {
            scanner.clear();
          } catch {
            // 片付けの失敗は無視する
          }
        }
      });
    };
  }, [elementId]);

  return <div id={elementId} className={css({ size: "full" })} />;
}
