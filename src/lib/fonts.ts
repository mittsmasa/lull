import { Archivo, DM_Mono, M_PLUS_Rounded_1c } from "next/font/google";

/** 和文・本文 */
export const mPlusRounded = M_PLUS_Rounded_1c({
  subsets: ["latin"],
  weight: ["400", "500", "700", "800"],
  variable: "--font-m-plus-rounded",
  display: "swap",
});

/** 欧文見出し。font-stretch 62% で細長い大文字にするため wdth 軸を取る */
export const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

/** 数字・時刻・ラベル */
export const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dm-mono",
  display: "swap",
});

export const fontVariables = [
  mPlusRounded.variable,
  archivo.variable,
  dmMono.variable,
];
