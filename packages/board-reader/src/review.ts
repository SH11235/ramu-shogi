/**
 * 読み取りに自信の無い升だけを、利用者が選んだときにサーバーへ送って読み直せるか。ビルドの設定が無ければ、送る処理は
 * 配る JS に入らない。
 */
export const canReview = () => import.meta.env.VITE_BOARD_REVIEW === "true";
