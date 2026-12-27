/** 1 日に出す手数。1 日につき 1 問ずつ */
export const TSUME_LENGTHS = [3, 5, 7] as const;
export type TsumeLength = (typeof TSUME_LENGTHS)[number];
