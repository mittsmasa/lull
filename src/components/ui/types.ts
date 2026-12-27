/** 部品の見た目は variant で選ぶ。呼び出し側からクラスや style を足せないようにする */
export type Unstyled<Props> = Omit<Props, "className" | "style">;
