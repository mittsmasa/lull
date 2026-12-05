"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type QrCodeProps = {
  /** QR に入れるパス。表示中のオリジンを前に付ける */
  path: string;
  /** 表示の一辺（px） */
  size: number;
  alt: string;
  className?: string;
};

/**
 * 入場パスの QR。ブラウザで生成する（オリジンは開いている端末の URL）。
 * 生成中・失敗時は同じ大きさの面を置き、周りの配置を動かさない
 */
export function QrCode({ path, size, alt, className }: QrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    const url = `${window.location.origin}${path}`;
    // 高密度ディスプレイでも潰れないよう 2 倍で描く
    QRCode.toDataURL(url, { width: size * 2, margin: 1 })
      .then(setDataUrl)
      .catch((error) => {
        console.error("Failed to generate QR code:", error);
        setDataUrl(null);
      });
  }, [path, size]);

  if (!dataUrl) {
    return (
      <div
        role="img"
        aria-label={`${alt}（準備中）`}
        className={cn("shrink-0 animate-pulse bg-rule/60", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    // oxlint-disable-next-line nextjs/no-img-element -- data URL のため next/image 不要
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      className={cn("shrink-0 bg-ticket", className)}
    />
  );
}
