import { t } from "@shogi/i18n";

export const candidateLabels = () => ({
    rank: (n: number) => t("bookPage.line.rank", { n }),
    value: (value: string) => t("bookPage.moves.value", { value }),
    count: (n: number) => t("bookPage.moves.plies", { n }),
    none: t("bookPage.moves.noAhead"),
    limit: t("bookPage.moves.limit"),
    repetition: t("bookPage.moves.repetition"),
    short: {
        count: (n: number) => t("bookPage.moves.length", { n }),
        none: t("bookPage.moves.noAhead"),
        limit: t("bookPage.moves.longest"),
        repetition: t("bookPage.moves.repetition"),
    },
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
    more: (n: number) => t("bookPage.line.otherCount", { n }),
    moreAt: (n: number, more: number) => t("bookPage.line.othersAt", { n, more }),
    left: t("bookPage.line.outside"),
    detour: t("bookPage.line.detour"),
    added: t("bookPage.moves.added"),
    noValue: t("bookPage.moves.noValue"),
});
