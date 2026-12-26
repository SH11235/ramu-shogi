import { t } from "@shogi/i18n";
import { studyMoveArrow } from "@shogi/ui/components/study-workspace/studyView";
import { formatBookMove } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { createWebEngineOptions } from "../../../platform/wasm-engine-client";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { moveRowFocus } from "../moves/moveRowFocus";
import { useAhead } from "../moves/useAhead";
import { VirtualRows } from "../moves/VirtualRows";
import { useBookViewer } from "../viewer/context";
import { hasOpenDialog, isTyping } from "../viewer/keys";
import { Panel } from "../viewer/Panel";
import { AddButton } from "./AddButton";
import {
    ANALYSIS_COLUMNS,
    AnalysisRow,
    BOOK_ONLY_ROW_HEIGHT,
    READ_ROW_HEIGHT,
} from "./AnalysisRow";
import { addAction } from "./adding";
import { analysisRows, type ReadList, settleList } from "./reading";
import type { AnalysisSwitch } from "./useAnalysisSwitch";
import { useBookReader } from "./useBookReader";

/** これより狭い欄では、足すボタンが見出しの行に入らない。 */
const MIN_WIDTH_FOR_BUTTON = 360;
const TITLE_HEIGHT = 44;
const COLUMNS_HEIGHT = 24;
const NOTE_HEIGHT = 48;

function Note({ children }: { children: ReactNode }) {
    return (
        <div
            role="status"
            className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-2"
        >
            {children}
        </div>
    );
}

interface AnalyzePanelProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
}

/** 検討の欄。候補手の欄と同じ大きさで、代わりに出す。 */
export function AnalyzePanel({ analysis, exporting }: AnalyzePanelProps) {
    const viewer = useBookViewer();
    const { state, view, layout, line, current, loading, actions, setBoardMarks } = viewer;
    const { position, sfen } = current;
    const [engine] = useState(() => createWebEngineOptions()[0]);
    const { readings, ready, trouble } = useBookReader({
        engine,
        manifestUrl: import.meta.env.VITE_NNUE_MANIFEST_URL as string,
        target: { line: view.line, ply: current.ply, sfen },
        reading: analysis.reading,
        onTrouble: analysis.stop,
    });
    const edits = useAdditionEdits();

    const [chosen, setChosen] = useState<{ sfen: string; usi: string } | null>(null);
    const picked = chosen?.sfen === sfen ? chosen.usi : null;
    const reading = readings.get(sfen);
    const [shown, setShown] = useState<ReadList | null>(null);
    const list = reading ? settleList(shown, reading, picked) : null;
    if (list && list !== shown) setShown(list);

    const rows = analysisRows(list?.moves ?? [], current.moves);
    const selected = rows.find(({ usi }) => usi === picked) ?? rows[0];

    const [visible, setVisible] = useState<string[]>([]);
    const ahead = useAhead(
        current,
        current.moves
            .map(({ usi }) => usi)
            .filter((usi) => usi === selected?.usi || visible.includes(usi)),
    );
    const action =
        selected &&
        addAction({
            line,
            index: current.ply - line[0].ply,
            row: selected,
            ahead: ahead(selected.usi),
            groups: state.additions.groups,
            writable: state.writable,
        });

    async function act() {
        if (!action || !selected || edits.busy) return;
        // 足した後に並べ替わっても、ボタンが指す手を変えない。
        setChosen({ sfen, usi: selected.usi });
        if (action.kind === "undo") await edits.remove(action.group);
        if ((action.kind === "add" || action.kind === "revise") && action.ready) {
            await edits.add(action.steps);
        }
    }
    const press = (usi: string) => {
        if (selected?.usi === usi) actions.choose(usi);
        else setChosen({ sfen, usi });
    };

    const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
        if (
            event.defaultPrevented ||
            event.repeat ||
            event.ctrlKey ||
            event.altKey ||
            event.metaKey ||
            isTyping(event) ||
            hasOpenDialog()
        ) {
            return;
        }
        const row = /^[1-9]$/.test(event.key) ? rows[Number(event.key) - 1] : undefined;
        if (row) {
            event.preventDefault();
            setChosen({ sfen, usi: row.usi });
        } else if (event.key === "a" || event.key === "A") {
            event.preventDefault();
            void act();
        }
    });
    useEffect(() => {
        const listener = (event: KeyboardEvent) => onKeyDown(event);
        document.addEventListener("keydown", listener);
        return () => document.removeEventListener("keydown", listener);
    }, []);

    // 行を選んでいる間は並べ替えないので、いちばん上の行が 1 位とは限らない。
    const best = (picked === null ? list : reading)?.moves[0]?.usi;
    const markBest = useEffectEvent((usi: string | undefined) => {
        const arrow = usi ? studyMoveArrow(usi, position.turn, "primary") : null;
        setBoardMarks(arrow && { arrows: [arrow] });
    });
    useEffect(() => markBest(best), [best, sfen]);
    useEffect(() => () => setBoardMarks(null), [setBoardMarks]);

    const button = action && (
        <AddButton
            action={action}
            move={formatBookMove(position, selected.usi)}
            busy={edits.busy}
            onPress={() => void act()}
        />
    );
    const narrow = layout.movesWidth < MIN_WIDTH_FOR_BUTTON;
    const note = exporting || trouble !== null;
    const height =
        (layout.kind === "phone" ? layout.panelHeight : layout.movesHeight) -
        TITLE_HEIGHT * (narrow ? 2 : 1) -
        COLUMNS_HEIGHT -
        (note ? NOTE_HEIGHT : 0);

    return (
        <Panel
            title={t("bookPage.analyze.title")}
            actions={!narrow && button}
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            takesFocus={false}
            fixed={
                <>
                    {narrow && (
                        <div className="flex h-11 shrink-0 items-center justify-end border-b border-border">
                            {button}
                        </div>
                    )}
                    <div
                        className={`${ANALYSIS_COLUMNS} relative h-6 shrink-0 items-center border-b border-border text-xs text-wafuu-sumi-light`}
                    >
                        <span>{t("bookPage.analyze.move")}</span>
                        <span className="text-right">{t("bookPage.analyze.title")}</span>
                        <span className="text-right">{t("bookPage.analyze.book")}</span>
                        <span className="absolute right-2 flex items-center gap-1 whitespace-nowrap">
                            {analysis.reading && !ready ? (
                                <span role="status" className="flex items-center gap-1">
                                    <Spinner size="sm" />
                                    {t("bookPage.analyze.preparing")}
                                </span>
                            ) : (
                                reading &&
                                (analysis.reading
                                    ? t("bookPage.analyze.depth", { n: reading.depth })
                                    : t("bookPage.analyze.stopped", { n: reading.depth }))
                            )}
                        </span>
                    </div>
                    {exporting ? (
                        <Note>{t("bookPage.export.analysisPaused")}</Note>
                    ) : trouble === "noEvaluator" ? (
                        <Note>
                            {t("bookPage.analyze.noEvaluator")}
                            <Button asChild variant="outline" className="px-3">
                                <Link to="/nnue">{t("bookPage.analyze.chooseEvaluator")}</Link>
                            </Button>
                        </Note>
                    ) : (
                        trouble === "failed" && (
                            <Note>
                                {t("bookPage.analyze.failed")}
                                <Button variant="outline" className="px-3" onClick={analysis.start}>
                                    {t("bookPage.analyze.retry")}
                                </Button>
                            </Note>
                        )
                    )}
                </>
            }
        >
            <VirtualRows
                rows={rows.map((row) => ({
                    key: row.usi,
                    height: row.read ? READ_ROW_HEIGHT : BOOK_ONLY_ROW_HEIGHT,
                    node: () => (
                        <AnalysisRow
                            row={row}
                            position={position}
                            known={!loading}
                            ahead={ahead(row.usi)}
                            selected={row === selected}
                            onPress={() => press(row.usi)}
                            onAdvance={() => actions.choose(row.usi)}
                        />
                    ),
                }))}
                height={height}
                top={0}
                anchor={sfen}
                contain={layout.pageHeight === layout.h}
                onVisible={setVisible}
                onKeyDown={moveRowFocus}
            />
        </Panel>
    );
}
