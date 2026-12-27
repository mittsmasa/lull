import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatYenJa, formatYenNumber } from "@/lib/format";
import { css } from "@/styled-system/css";
import { ReceiveElectronicConfirm } from "./payment-section";
import { linkStyle, MobileTop, TopButton } from "./reception-parts";

/**
 * 決済 QR（M9-payqr）。受付の端末に QR を出し、ゲストが自分のスマホで読んで払う。
 * 約 1 分確かめて未確認なら QR を消して「確認できなかった」と言い切り、3 つの操作を出す。
 * モバイルは 1 画面、PC は右パネル（カメラは止める）。
 */
export function PayQrPanel({
  title,
  amount,
  url,
  exhausted,
  pending,
  partial,
  onBack,
  onRecheck,
  onReceiveElectronic,
}: {
  /** 「山田 太郎 ほか 2 名」 */
  title: string;
  /** この QR で受け取る額（差額決済なら差額） */
  amount: number;
  url: string;
  exhausted: boolean;
  pending: boolean;
  /** 一部受領済みで差額を受け取る */
  partial: boolean;
  onBack: () => void;
  onRecheck: () => void;
  onReceiveElectronic: () => void;
}) {
  const image = useQrImage(exhausted ? null : url);
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      className={css({ display: "flex", flex: "1", flexDirection: "column" })}
    >
      <MobileTop
        left={<TopButton onClick={onBack}>戻る</TopButton>}
        title="お支払い"
      />
      {exhausted ? (
        <div
          className={css({
            display: "flex",
            flex: "1",
            flexDirection: "column",
            justifyContent: "center",
            gap: "3.5",
            px: { base: "18px", md: "8" },
            py: { base: "3.5", md: "6" },
          })}
        >
          <h2 className={css({ fontWeight: "bold", fontSize: "base" })}>
            {title} ・{" "}
            <span className={css({ textStyle: "num" })}>
              {formatYenJa(amount)}
            </span>
          </h2>
          <Notice title="入金をまだ確認できていません" live>
            ゲストの画面で支払いが終わっているか見せてもらってください。終わっていれば数分で反映されます。
          </Notice>
          <Button size="lg" width="full" onClick={onRecheck}>
            もう一度確認
          </Button>
          {confirming ? (
            <ReceiveElectronicConfirm
              amount={amount}
              pending={pending}
              onConfirm={() => {
                setConfirming(false);
                onReceiveElectronic();
              }}
              onCancel={() => setConfirming(false)}
            />
          ) : (
            <Button
              variant="outline"
              width="full"
              disabled={pending}
              onClick={() => setConfirming(true)}
            >
              電子決済で受領を記録
            </Button>
          )}
          <Button variant="quiet" width="full" onClick={onBack}>
            あとで（未払いのまま戻る）
          </Button>
        </div>
      ) : (
        <div
          className={css({
            display: "flex",
            flex: "1",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: { base: "4", md: "3" },
            px: { base: "18px", md: "8" },
            py: "6",
            textAlign: "center",
          })}
        >
          <h2 className={css({ fontWeight: "bold", fontSize: "base" })}>
            {title}
          </h2>
          <p
            className={css({
              fontWeight: "medium",
              textStyle: "num",
              fontSize: { base: "40px", md: "34px" },
              color: "wine",
              lineHeight: "1",
            })}
          >
            {formatYenNumber(amount)}
            <span className={css({ fontSize: { base: "18px", md: "base" } })}>
              {" "}
              円
            </span>
          </p>
          {partial && (
            <p className={css({ fontSize: "12px", color: "ink2" })}>
              受領済みの額との差額です
            </p>
          )}
          <div
            className={css({
              m: "3",
              display: "flex",
              size: { base: "240px", md: "220px" },
              flex: "none",
              alignItems: "center",
              justifyContent: "center",
              bg: "ticket",
              shadow: "0 0 0 12px var(--l-card)",
            })}
          >
            {image.state === "ready" ? (
              // oxlint-disable-next-line nextjs/no-img-element -- data URL のため next/image は使わない
              <img
                src={image.src}
                alt="お支払い用の QR コード"
                width={240}
                height={240}
                className={css({ size: "full" })}
              />
            ) : image.state === "error" ? (
              <Notice title="QR を表示できませんでした">
                戻って、もう一度「決済 QR を出す」を押してください。
              </Notice>
            ) : (
              <span
                role="status"
                aria-label="QR を準備しています"
                className={css({
                  size: "full",
                  animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                  bg: "rule/50",
                  _motionReduce: { animation: "none" },
                })}
              />
            )}
          </div>
          <p className={css({ mt: "2", fontSize: "13px", color: "ink2" })}>
            ゲストのスマホのカメラで読んでもらってください
          </p>
          <Badge variant="wait" role="status">
            入金を確認しています
          </Badge>
          <button
            type="button"
            onClick={onBack}
            className={css(linkStyle, {
              display: { base: "none", md: "inline" },
            })}
          >
            戻る
          </button>
        </div>
      )}
    </div>
  );
}

type QrImage =
  | { state: "loading" }
  | { state: "ready"; src: string }
  | { state: "error" };

function useQrImage(url: string | null): QrImage {
  const [image, setImage] = useState<QrImage>({ state: "loading" });
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setImage({ state: "loading" });
    QRCode.toDataURL(url, { width: 480, margin: 1 })
      .then((src) => {
        if (!cancelled) setImage({ state: "ready", src });
      })
      .catch((error) => {
        console.error("Failed to generate checkout QR code:", error);
        if (!cancelled) setImage({ state: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return image;
}
