import { formatFileSize } from "@shogi/app-core";
import type { BookProgress, RecentBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { BookMiniBoard } from "@shogi/ui/components/book/BookBoards";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { useMediaQuery } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { walkLine } from "../positions";
import {
    SAMPLE_BYTES,
    SAMPLE_LICENSE_URL,
    SAMPLE_OPENINGS,
    SAMPLE_POSITIONS,
    type SampleOpening,
    sampleLine,
} from "../sample";
import type { RowFailure } from "./RecentBooks";
import { lastPoint, positionsText } from "./text";
import { FailureLine, Waiting } from "./Waiting";

const NO_MARKS: ReadonlySet<string> = new Set();

const openingName = (opening: SampleOpening) => {
    const names = {
        kakugawari: t("bookPage.open.opening.kakugawari"),
        aigakari: t("bookPage.open.opening.aigakari"),
        yagura: t("bookPage.open.opening.yagura"),
        yokofudori: t("bookPage.open.opening.yokofudori"),
        shikenbisha: t("bookPage.open.opening.shikenbisha"),
        nakabisha: t("bookPage.open.opening.nakabisha"),
        gangi: t("bookPage.open.opening.gangi"),
    };
    return names[opening];
};

interface SampleBookProps {
    /** 見本がもう端末にあり、取りに行かずに開ける。 */
    downloaded: boolean;
    /** 渡された局面。あれば、戦型の代わりにこの 1 枚を出す。 */
    handed: RecentBook["last"];
    /** 開いている札。URL から開いたときは札が無いので、見出しの下に進みを出す。 */
    waiting: { opening?: SampleOpening; progress: BookProgress | null } | null;
    failure: RowFailure | null;
    onOpen: (opening?: SampleOpening) => void;
}

export function SampleBook({ downloaded, handed, waiting, failure, onOpen }: SampleBookProps) {
    const wide = useMediaQuery("(min-width: 1024px)");
    const place = lastPoint(handed, useMoveDisplayNotation());
    const cards = place
        ? [
              {
                  opening: undefined,
                  sfen: place.point.sfen,
                  name: place.text || t("bookPage.viewer.start"),
              },
          ]
        : SAMPLE_OPENINGS.map((opening) => {
              const line = sampleLine(opening);
              const { sfen } = walkLine(line)[line.moves.length];
              return { opening, sfen, name: openingName(opening) };
          });
    return (
        <section className="flex flex-col gap-3">
            <div className="relative flex flex-col gap-1 pb-2">
                <h2 className={SECTION_TITLE_CLASS}>{t("bookPage.open.sample")}</h2>
                {failure ? (
                    <FailureLine {...failure} />
                ) : (
                    <p className="flex flex-wrap items-center gap-x-3 text-xs text-wafuu-sumi-light">
                        <span>{positionsText(SAMPLE_POSITIONS)}</span>
                        {!downloaded && (
                            <span>
                                {t("bookPage.open.download", {
                                    size: formatFileSize(SAMPLE_BYTES),
                                })}
                            </span>
                        )}
                        <a
                            href={SAMPLE_LICENSE_URL}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-10 items-center underline"
                        >
                            {t("bookPage.open.license")}
                        </a>
                    </p>
                )}
                {waiting && !waiting.opening && <Waiting progress={waiting.progress} />}
            </div>
            <ul className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
                {cards.map(({ opening, sfen, name }) => (
                    <li key={name} className="relative">
                        <button
                            type="button"
                            data-usage-action="book.open"
                            className="flex w-full flex-col items-center gap-1 rounded-md py-2 text-base font-medium text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
                            onClick={() => onOpen(opening)}
                        >
                            <BookMiniBoard
                                sfen={sfen}
                                cellSize={wide ? 12 : 14}
                                marked={NO_MARKS}
                            />
                            {name}
                        </button>
                        {opening && waiting?.opening === opening && (
                            <Waiting progress={waiting.progress} />
                        )}
                    </li>
                ))}
            </ul>
        </section>
    );
}
