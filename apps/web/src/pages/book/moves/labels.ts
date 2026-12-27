import { t } from "@shogi/i18n";

export const candidateLabels = () => ({
    rank: (n: number) => t("bookPage.line.rank", { n }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    count: (n: number) => t("bookPage.moves.plies", { n }),
    none: t("bookPage.moves.noAhead"),
    merge: (n: number) => t("bookPage.moves.merge", { n }),
    limit: t("bookPage.moves.limit"),
    repetition: t("bookPage.moves.repetition"),
    record: t("bookPage.moves.played"),
    added: t("bookPage.moves.added"),
    revised: t("bookPage.moves.revised"),
    noValue: t("bookPage.moves.noValue"),
});

export const lineLabels = () => ({
    move: (n: number, rank: number | null, move: string) =>
        rank === null
            ? t("bookPage.line.move", { n, move })
            : t("bookPage.line.rankedMove", { n, rank, move }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    rank: (n: number) => t("bookPage.line.rank", { n }),
    more: (n: number) => t("bookPage.line.moreCount", { n }),
    moreAt: (n: number, more: number) => t("bookPage.line.moreAt", { n, more }),
    outside: t("bookPage.line.outside"),
    added: t("bookPage.moves.added"),
    noValue: t("bookPage.moves.noValue"),
});
