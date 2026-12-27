import { useId } from "react";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 招待状側の手描きの線画。管理画面・受付では使わない。
 * 線にゆらぎのフィルタ（feTurbulence + feDisplacementMap）を掛けて手で描いた線に見せる。
 */

const CHEERS_GLASS =
  "M29 17 C34 15.8 45 16.6 51.2 18.2 C51.6 27.5 48.8 39.5 40.6 42.6 C32.8 41.2 29.4 31 29 17 M40.6 42.6 C40 48 41.2 55 40.2 60.6 M31.2 61.2 C36 59.6 44 60.1 48.8 61.8";
const CHEERS_GLASS_RIM = " M30.6 22.5 C36 23.6 44 23.2 49.8 22.4";
const CHEERS_MUG =
  "M65.4 23.6 C72 22.4 80 23.1 86.6 24.1 C86.1 36 85.2 50 84.1 60.6 C78 61.7 73 61.1 67.4 60.2 C67 48 66.1 36 65.4 23.6 M86.3 31.2 C93.2 29.8 97.2 36.4 95.1 43 C93.6 48.2 89 50.3 85 49.6";
const CHEERS_FOAM =
  " M63.8 24.2 C64.8 18 70.2 16.4 74 19.6 C76.6 14.8 83.2 15.4 85.6 20.2 C88.2 19.4 89.2 22.6 87.4 24.6";
const CHEERS_SPARKS =
  "M57.4 11.2 C57.7 8.4 58 5.6 58.3 2.8 M51 13.6 C49.6 12.1 48.4 10.6 47.1 9.1 M65 13.5 C66.4 11.9 67.8 10.5 69.4 9.1 ";
const CHEERS_STAR =
  "M104.1 6.6 C104.3 8.6 103.9 10.8 104.2 12.8 M101 9.8 C103 9.5 105.1 9.9 107.2 9.6 ";
const CHEERS_MOON =
  "M106.6 58 C99 60.2 97 70.2 103.6 74.6 C108.2 77.6 114.2 75.4 116.6 70.8 C111 73.2 105.4 69.6 105 64 C104.8 61.6 105.4 59.6 106.6 58";

const PIANO =
  "M6 40 C6.4 30 14 22.6 26 21.4 C40 20 50 24 58 30 C64 34.4 70 34 76 31.6 C82 29.4 88 31 90.4 36 C91.6 39 90.6 42 88 43.6 C70 45.6 30 46 6.4 44.6 C5.6 43 5.6 41.6 6 40 M8 44.6 C8.2 48 7.8 51.6 8.2 55 M86 43.8 C86.4 47.4 85.8 51 86.2 55";
const PIANO_PEDAL = " M30 46 C30.2 49 29.8 52 30.1 55";
const PIANO_LID = " M26 21.4 C30 12 38 6.6 46 4.6";

const MOON_SMALL =
  "M48 16 C38 20 34 34 42 44 C49 53 63 52 70 44 C60 48 49 42 47 32 C46 26 46.6 20 48 16 M16 14 C16.3 18 15.8 22.4 16.2 26.4 M12.6 20.2 C15.4 19.8 18.4 20.4 21.2 20";
const MOON_SMALL_STARS =
  " M80 50 C80.2 53 79.8 56.2 80.1 59.2 M76.6 54.6 C79 54.3 81.4 54.7 83.8 54.4 M24 52 C24.2 54 23.8 56.2 24.1 58.2 M21.4 55.2 C23.2 54.9 25 55.3 26.8 55";
const MOON_LARGE =
  "M70 20 C58 24 54 40 64 52 C72 62 88 60 96 50 C84 55 72 48 70 36 C69 30 69 24 70 20 M30 18 C30.3 22 29.8 26.4 30.2 30.4 M26.6 24.2 C29.4 23.8 32.4 24.4 35.2 24 M42 52 C42.2 55 41.8 58.2 42.1 61.2 M38.6 56.6 C41 56.3 43.4 56.7 45.8 56.4 M104 14 C104.2 16.4 103.8 19 104.1 21.4 M101.2 17.8 C103.2 17.5 105.2 17.9 107.2 17.6";

type CheersParts = {
  /** グラスの縁の線 */
  rim?: boolean;
  /** ジョッキの泡 */
  foam?: boolean;
  /** 乾杯の火花 */
  sparks?: boolean;
  /** 右上の星 */
  star?: boolean;
  /** 右下の月 */
  moon?: boolean;
};

export type HandArtProps = {
  /** 線の色。帯の上は ticket、紙の上は wine */
  tone?: "ticket" | "wine";
  /** 線の太さ（viewBox 単位） */
  strokeWidth?: number;
  width: number;
  css?: SystemStyleObject;
} & (
  | ({ art: "cheers" } & CheersParts)
  | { art: "piano"; pedal?: boolean; lid?: boolean }
  | { art: "moon"; size?: "small" | "large"; stars?: boolean }
);

function drawing(props: HandArtProps): {
  viewBox: [number, number];
  body: React.ReactNode;
} {
  switch (props.art) {
    case "cheers": {
      const decor = `${props.sparks ? CHEERS_SPARKS : ""}${props.star ? CHEERS_STAR : ""}${props.moon ? CHEERS_MOON : ""}`;
      return {
        viewBox: [120, 84],
        body: (
          <>
            <g transform="rotate(-13 40 40)">
              <path d={CHEERS_GLASS + (props.rim ? CHEERS_GLASS_RIM : "")} />
            </g>
            <g transform="rotate(15 76 40)">
              <path d={CHEERS_MUG + (props.foam ? CHEERS_FOAM : "")} />
            </g>
            {decor && <path d={decor.trim()} />}
          </>
        ),
      };
    }
    case "piano":
      return {
        viewBox: [96, 62],
        body: (
          <path
            d={
              PIANO +
              (props.pedal ? PIANO_PEDAL : "") +
              (props.lid ? PIANO_LID : "")
            }
          />
        ),
      };
    case "moon":
      return props.size === "large"
        ? { viewBox: [120, 84], body: <path d={MOON_LARGE} /> }
        : {
            viewBox: [96, 72],
            body: (
              <path d={MOON_SMALL + (props.stars ? MOON_SMALL_STARS : "")} />
            ),
          };
  }
}

export function HandArt(props: HandArtProps) {
  // 同じページに複数置いてもフィルタの id がぶつからないようにする
  const filterId = `lv-hand-${useId().replace(/:/g, "")}`;
  const { viewBox, body } = drawing(props);
  const [vw, vh] = viewBox;
  return (
    <svg
      aria-hidden="true"
      width={props.width}
      height={Math.round((props.width * vh) / vw)}
      viewBox={`0 0 ${vw} ${vh}`}
      className={css(
        { pointerEvents: "none", fill: "none" },
        props.tone === "wine" ? { stroke: "wine" } : { stroke: "ticket" },
        props.css,
      )}
      strokeWidth={props.strokeWidth ?? 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <filter id={filterId} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.8"
            numOctaves={2}
            seed={4}
          />
          <feDisplacementMap in="SourceGraphic" scale={1.5} />
        </filter>
      </defs>
      <g filter={`url(#${filterId})`}>{body}</g>
    </svg>
  );
}
