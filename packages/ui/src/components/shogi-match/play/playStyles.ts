/**
 * 対局画面（`screen="play"`）の部品で共通に使う見た目。
 *
 * サイトの和の配色（和紙・墨・朱・藍）に寄せる。主ボタンは朱、枠と文字は暖色の墨・和風の枠線、
 * 背景付きの欄（`Card` の washi）は「脇に置く補足情報」（棋譜・ヒント）だけに使う。
 */

import { PAGE_TITLE_CLASS } from "../../heading-styles";

/** 主ボタン（その画面で 1 つだけ）。ホバーで地を明るくすると白文字が 4.5:1 を割るので、暗くして示す。 */
export const PLAY_PRIMARY_BUTTON =
    "bg-wafuu-shu text-wafuu-shu-fg shadow-none hover:bg-wafuu-shu hover:brightness-95";

/** 副ボタン。 */
export const PLAY_OUTLINE_BUTTON =
    "min-h-10 border-border bg-background text-wafuu-sumi hover:bg-wafuu-washi-warm hover:text-wafuu-sumi";

/** 枠の無い控えめなボタン（副ボタンと並べる、次に選ばれる操作）。 */
export const PLAY_TEXT_BUTTON =
    "min-h-10 bg-transparent text-wafuu-sumi-light shadow-none hover:bg-wafuu-washi-warm hover:text-wafuu-sumi";

/** 画面の見出し（設定・局面編集・終局の結果）。 */
export const PLAY_HEADING = PAGE_TITLE_CLASS;

/** 文中のリンク。 */
export const PLAY_TEXT_LINK =
    "inline-flex min-h-10 items-center rounded-sm underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0";
