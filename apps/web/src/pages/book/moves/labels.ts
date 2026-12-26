import { t } from "@shogi/i18n";

export const candidateLabels = () => ({
    ply: (n: number) => t("bookPage.viewer.ply", { n }),
    candidates: (n: number) => t("bookPage.moves.candidates", { n }),
    within30: (n: number) => t("bookPage.moves.within30", { n }),
    loss: t("bookPage.moves.loss"),
    lossBy: (n: number) => t("bookPage.moves.lossBy", { n }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    ahead: t("bookPage.moves.ahead"),
    count: (n: number) => t("bookPage.moves.plies", { n }),
    merge: (n: number) => t("bookPage.moves.merge", { n }),
    limit: t("bookPage.moves.limit"),
    repetition: t("bookPage.moves.repetition"),
    record: t("bookPage.moves.played"),
    added: t("bookPage.moves.added"),
    revised: t("bookPage.moves.revised"),
    noValue: t("bookPage.moves.noValue"),
});

export const lineLabels = () => ({
    ply: (n: number) => t("bookPage.line.ply", { n }),
    rank: (n: number) => t("bookPage.line.rank", { n }),
    more: (n: number) => t("bookPage.line.moreCount", { n }),
    added: t("bookPage.moves.added"),
    move: (n: number, rank: number | null, move: string) =>
        rank === null
            ? t("bookPage.line.move", { n, move })
            : t("bookPage.line.rankedMove", { n, rank, move }),
    moreAt: (n: number, more: number) => t("bookPage.line.moreAt", { n, more }),
});
