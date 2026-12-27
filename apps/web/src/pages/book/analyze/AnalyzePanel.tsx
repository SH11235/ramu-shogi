import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { FitText } from "@shogi/ui/components/book/BookText";
import { moveArrow } from "@shogi/ui/components/shogi-board-arrows";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { Button } from "@shogi/ui/primitives/button";
import { Spinner } from "@shogi/ui/primitives/spinner";
import {
    type ReactNode,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { createWebEngineOptions } from "../../../platform/wasm-engine-client";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { moveRowFocus } from "../moves/moveRowFocus";
import { useAhead } from "../moves/useAhead";
import { useShownPosition } from "../moves/useShownPosition";
import { VirtualRows } from "../moves/VirtualRows";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { hasOpenDialog, isTyping } from "../viewer/keys";
import { Panel } from "../viewer/Panel";
import { signed } from "../viewer/values";
import { AddButton } from "./AddButton";
import {
    ANALYSIS_COLUMNS,
    AnalysisRow,
    BOOK_ONLY_ROW_HEIGHT,
    READ_ROW_HEIGHT,
} from "./AnalysisRow";
import { addAction, changeOf } from "./adding";
import { analysisRows, type ReadList, settleList } from "./reading";
import type { AnalysisSwitch } from "./useAnalysisSwitch";
import { useBookReader } from "./useBookReader";
import { useEvaluatorDialog } from "./useEvaluatorDialog";

const TITLE_HEIGHT = 44;
const COLUMNS_HEIGHT = 24;
const NOTE_HEIGHT = 48;
/** ボタンが 2 つあると、理由と同じ行には並びきらない。 */
const NO_EVALUATOR_HEIGHT = 80;
/** 行を押した後、続けて足すか進むまでの間。 */
const HOLD_MS = 3000;
/** ボタンの中身がひとりでに替わったとき、前の中身を読んで押したとみなす間。 */
const MISPRESS_MS = 400;

function Note({ children, tall = false }: { children: ReactNode; tall?: boolean }) {
    return (
        <div
            role="status"
            className={cn(
                "flex shrink-0 items-center gap-x-3 border-b border-border px-2",
                tall ? "h-20 flex-wrap content-center gap-y-1" : "h-12",
            )}
        >
            {children}
        </div>
    );
}

interface AnalyzePanelProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
    /** 欄の全体の高さ。 */
    height: number;
}

/** 検討の欄。候補手の欄と同じ大きさで、代わりに出す。 */
export function AnalyzePanel({ analysis, exporting, height }: AnalyzePanelProps) {
    const viewer = useBookViewer();
    const { state, view, layout, line, current, loading, actions, setBoardMarks } = viewer;
    const { position, sfen } = current;
    const notation = useMoveDisplayNotation();
    const [engine] = useState(() => createWebEngineOptions()[0]);
    const { readings, ready, trouble, dialog } = useBookReader({
        engine,
        target: { line: view.line, ply: current.ply, sfen },
        analysis,
    });
    const { openEvaluators, evaluatorDialog } = useEvaluatorDialog(analysis.start);
    const edits = useAdditionEdits();

    const [chosen, setChosen] = useState<{ sfen: string; usi: string } | null>(null);
    const picked = chosen?.sfen === sfen ? chosen.usi : null;
    const reading = readings.get(sfen);
    const { at } = useShownPosition();
    const [pressed, setPressed] = useState<{ usi: string } | null>(null);
    useEffect(() => {
        if (!pressed) return;
        const timer = setTimeout(() => setPressed(null), HOLD_MS);
        return () => clearTimeout(timer);
    }, [pressed]);
    const held = analysis.reading && (pressed !== null || edits.busy);
    const [shown, setShown] = useState<ReadList | null>(null);
    const list = reading ? settleList(shown, reading, picked, held) : null;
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

    const name = selected ? formatBookMove(position, selected.usi, notation) : "";
    const [said, setSaid] = useState("");

    const changedAt = useRef(0);
    const onChanged = useEffectEvent(() => {
        if (!pressed) changedAt.current = Date.now();
    });
    useLayoutEffect(() => onChanged(), [selected?.usi, action?.kind]);

    /** 手を変え始める。替わったばかりのボタンを押したときは、始めない。 */
    function begin() {
        if (!selected || edits.busy || Date.now() - changedAt.current < MISPRESS_MS) return false;
        // 足した後に並べ替わっても、ボタンが指す手を変えない。
        setChosen({ sfen, usi: selected.usi });
        setPressed(null);
        setSaid("");
        return true;
    }
    /** 朱のボタンと A。足すか、値を替える。 */
    async function apply() {
        const change = changeOf(action);
        if (!change || !begin()) return;
        const done =
            action?.kind === "undo"
                ? await edits.replace(action.group, change.steps)
                : await edits.add(change.steps);
        if (!done) return;
        const move = withTurnMark(position.turn, name);
        setSaid(
            "value" in change
                ? t("bookPage.analyze.replaced", { move, value: signed(change.value) })
                : t("bookPage.analyze.added", { move }),
        );
    }
    async function undo() {
        if (action?.kind !== "undo" || !begin()) return;
        const removed = await edits.remove(action.group.id);
        if (!removed) return;
        actions.notify({
            message: removed.message,
            action: {
                label: t("bookPage.added.restore"),
                onSelect: () => void edits.restore(removed),
            },
        });
    }
    function pick(usi: string) {
        setChosen({ sfen, usi });
        setPressed({ usi });
    }
    const press = (usi: string) => {
        if (selected?.usi === usi) actions.choose(usi);
        else pick(usi);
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
            pick(row.usi);
        } else if (event.key === "a" || event.key === "A") {
            event.preventDefault();
            void apply();
        }
    });
    useEffect(() => {
        const listener = (event: KeyboardEvent) => onKeyDown(event);
        document.addEventListener("keydown", listener);
        return () => document.removeEventListener("keydown", listener);
    }, []);

    // 押した直後は並べ替えないので、いちばん上の行が 1 位とは限らない。
    const best = reading?.moves[0]?.usi;
    const markBest = useEffectEvent((usi: string | undefined) => {
        const arrow = usi ? moveArrow(usi, position.turn, "primary") : null;
        setBoardMarks(arrow && { arrows: [arrow] });
    });
    useEffect(() => markBest(best), [best, sfen]);
    useEffect(() => () => setBoardMarks(null), [setBoardMarks]);

    const noEvaluator = !exporting && trouble === "noEvaluator";
    const note = exporting || trouble !== null;
    const noteHeight = noEvaluator ? NO_EVALUATOR_HEIGHT : NOTE_HEIGHT;
    // 止めたまま定跡の外へ出ると、出す行が 1 つも無い。閲覧と同じ欄にして、行き先を残す。
    if (at.known !== null && at.moves.length === 0 && !reading && !analysis.reading && !note) {
        return (
            <>
                {dialog}
                <SimilarPanel at={at} />
            </>
        );
    }

    return (
        <Panel
            title={
                action?.kind === "undo" ? (
                    // 狭い欄で手の名前とボタンが並びきらなければ、題を落とす。
                    <span className="flex h-7 flex-wrap overflow-hidden before:h-7 before:w-0">
                        {t("bookPage.analyze.title")}
                    </span>
                ) : (
                    t("bookPage.analyze.title")
                )
            }
            actions={
                // 足せない理由は、利用者が選んだ手にだけ出す。
                action &&
                (action.kind !== "derived" || picked !== null) && (
                    <AddButton
                        action={action}
                        move={name}
                        busy={edits.busy}
                        onPress={() => void apply()}
                        onUndo={() => void undo()}
                    />
                )
            }
            onClose={() => actions.setPanel("moves")}
            scroll={false}
            takesFocus={false}
            fixed={
                <>
                    <p role="status" className="sr-only">
                        {said}
                    </p>
                    <div
                        className={`${ANALYSIS_COLUMNS} h-6 shrink-0 items-center border-b border-border text-xs text-wafuu-sumi-light`}
                    >
                        <span>{t("bookPage.analyze.move")}</span>
                        <span className="text-right">{t("bookPage.analyze.title")}</span>
                        <span className="text-right">{t("bookPage.analyze.book")}</span>
                        <span className="flex min-w-0 justify-self-end">
                            {analysis.reading && !ready ? (
                                <span role="status" className="flex min-w-0 items-center gap-1">
                                    <Spinner size="sm" />
                                    <FitText>{t("bookPage.analyze.preparing")}</FitText>
                                </span>
                            ) : (
                                reading && (
                                    <FitText
                                        short={t("bookPage.analyze.depth", { n: reading.depth })}
                                    >
                                        {analysis.reading
                                            ? t("bookPage.analyze.depth", { n: reading.depth })
                                            : t("bookPage.analyze.stopped", { n: reading.depth })}
                                    </FitText>
                                )
                            )}
                        </span>
                    </div>
                    {dialog}
                    {evaluatorDialog}
                    {exporting ? (
                        <Note>{t("bookPage.export.analysisPaused")}</Note>
                    ) : (
                        trouble && (
                            <Note tall={noEvaluator}>
                                <span className={cn(noEvaluator && "w-full")}>
                                    {t(
                                        noEvaluator
                                            ? "bookPage.analyze.noEvaluator"
                                            : "bookPage.analyze.failed",
                                    )}
                                </span>
                                <Button className="px-3" onClick={analysis.start}>
                                    {t("bookPage.analyze.retry")}
                                </Button>
                                {noEvaluator && (
                                    <Button
                                        variant="outline"
                                        className="px-3"
                                        onClick={openEvaluators}
                                    >
                                        {t("bookPage.analyze.chooseEvaluator")}
                                    </Button>
                                )}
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
                    stays: row.usi === picked,
                    node: () => (
                        <AnalysisRow
                            row={row}
                            position={position}
                            depth={reading?.depth}
                            known={!loading}
                            ahead={ahead(row.usi)}
                            selected={row === selected}
                            onPress={() => press(row.usi)}
                            onAdvance={() => actions.choose(row.usi)}
                        />
                    ),
                }))}
                height={height - TITLE_HEIGHT - COLUMNS_HEIGHT - (note ? noteHeight : 0)}
                top={0}
                anchor={sfen}
                contain={layout.pageHeight === layout.h}
                onVisible={setVisible}
                onKeyDown={moveRowFocus}
            />
        </Panel>
    );
}
