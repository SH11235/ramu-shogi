/**
 * パスボタンコンポーネント
 *
 * パス手を実行するためのボタン。
 * - パス可能かどうかの状態に応じて有効/無効を切り替え
 * - 無効時も押せて、理由はツールチップと、押したときの知らせ（`onPass` の先）で伝える
 * - 押したらすぐ指す（押し間違いは「待った」で戻せる）
 */

import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../tooltip";

/** パス不可の理由 */
export type PassDisabledReason =
    | "in-check" // 王手されている
    | "no-rights" // パス権がない
    | "not-your-turn" // 自分の手番ではない
    | "disabled" // パス権機能が無効
    | "match-not-running" // 対局中でない
    | "checking"; // 合法手判定中

interface PassButtonProps {
    /** パス可能かどうか */
    canPass: boolean;
    /** パス不可の理由（ツールチップ表示用） */
    disabledReason?: PassDisabledReason;
    /** パスボタン押下時のコールバック。押せない間も呼ぶので、受け手が理由を知らせる */
    onPass: () => void;
    /** ボタンの文字に添える残りの回数（残りを別に書く場所が無いスマホの対局画面で渡す） */
    shownRemaining?: number;
    /** コンパクト表示（モバイル用） */
    compact?: boolean;
    /** 追加のクラス名 */
    className?: string;
}

/**
 * パス不可の理由をユーザー向けメッセージに変換
 */
export function getDisabledReasonMessage(reason?: PassDisabledReason): string {
    switch (reason) {
        case "in-check":
            return t("match.pass.inCheckMessage");
        case "no-rights":
            return t("match.pass.noRightsMessage");
        case "not-your-turn":
            return t("match.pass.notYourTurnMessage");
        case "disabled":
            return t("match.pass.disabledMessage");
        case "match-not-running":
            return t("match.pass.notPlayingMessage");
        case "checking":
            return t("match.pass.checkingLegalMovesMessage");
        default:
            return t("match.pass.unavailableMessage");
    }
}

/**
 * パスボタンコンポーネント
 */
export function PassButton({
    canPass,
    disabledReason,
    onPass,
    shownRemaining,
    compact = false,
    className,
}: PassButtonProps): ReactElement {
    const button = (
        <Button
            variant={canPass ? "outline" : "ghost"}
            size={compact ? "sm" : "default"}
            // 指で触るとツールチップが開かないので、`disabled` にせず、押したことを受け取る。
            aria-disabled={!canPass}
            onClick={onPass}
            className={cn(
                "min-w-[4rem]",
                !canPass && "cursor-default opacity-50 hover:bg-transparent",
                className,
            )}
            aria-label={
                canPass ? t("match.pass.confirmButton") : getDisabledReasonMessage(disabledReason)
            }
        >
            {shownRemaining === undefined
                ? t("match.pass.button")
                : t("match.playerBar.passRightsShortLabel", { remaining: shownRemaining })}
        </Button>
    );

    // パス不可の場合はツールチップで理由を表示
    return canPass ? (
        button
    ) : (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span className="inline-block">{button}</span>
                </TooltipTrigger>
                <TooltipContent>
                    <p>{getDisabledReasonMessage(disabledReason)}</p>
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
