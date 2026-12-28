import { t } from "@shogi/i18n";

export const candidateLabels = () => ({
    rank: (n: number) => t("bookPage.line.rank", { n }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    until: (n: number) => t("bookPage.moves.until", { n }),
    none: t("bookPage.moves.ends"),
    beyond: (n: number) => t("bookPage.moves.beyond", { n }),
    repetition: t("bookPage.moves.repetition"),
    merge: (n: number, move: string) => t("bookPage.moves.merge", { n, move }),
    open: (move: string, until: string) => t("bookPage.moves.open", { move, until }),
    ply: (n: number) => t("bookPage.viewer.ply", { n }),
    move: (n: number, move: string) => t("bookPage.line.move", { n, move }),
    record: t("bookPage.moves.record"),
    added: t("bookPage.moves.added"),
    revised: t("bookPage.moves.revised"),
    noValue: t("bookPage.moves.noValue"),
    outside: t("bookPage.line.outside"),
    read: (value: string) => `${t("bookPage.analyze.reading")} ${value}`,
    unread: t("bookPage.analyze.unread"),
    waiting: t("bookPage.analyze.searching"),
    mate: t("bookPage.analyze.mate"),
});

export const lineLabels = () => ({
    move: (n: number, move: string) => t("bookPage.line.move", { n, move }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    more: t("bookPage.line.others"),
    moreAt: (n: number, more: number) => t("bookPage.line.othersAt", { n, more }),
    added: t("bookPage.tree.added"),
    noValue: t("bookPage.moves.noValue"),
});
