import { t } from "@shogi/i18n";
import type { StudyReadKind } from "./StudyReadModeGroup";

/** 候補手の欄に出す答えが無いときの内容。 */
export interface StudyCandidatesEmpty {
    text: string;
    /** 「全体を解析」の確認を開くボタン。近くに同じボタンが見えている画面では渡さない。 */
    start?: { id: string; onOpen: () => void };
}

/** 候補手の欄に出す答えが無い理由。始められるときだけ、始め方を案内する。 */
export function studyCandidatesEmptyText({
    readKind,
    following,
    canRead,
}: {
    readKind: StudyReadKind;
    /** 「解析」が入っている。 */
    following: boolean;
    /** この局面を読み始められる。 */
    canRead: boolean;
}): string {
    if (readKind === "mate") {
        return following
            ? t("study.candidates.checkingMateLabel")
            : t("study.readMode.mateDescription");
    }
    return following || !canRead
        ? t("study.positionBand.unanalyzedLabel")
        : t("study.candidates.emptyLabel");
}
