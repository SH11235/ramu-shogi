import { formatFileSize, type NnueSelection } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { NextIcon } from "@shogi/ui/components/kifu-navigation-icons";
import { NnueLibraryDialog } from "@shogi/ui/components/nnue-library/NnueLibraryDialog";
import { presetText } from "@shogi/ui/components/nnue-library/presetText";
import { presetDownloadSize } from "@shogi/ui/components/shogi-match/hooks/useMatchNnueDownload";
import {
    isNnueSelectionUsable,
    isSameNnueSelection,
} from "@shogi/ui/components/shogi-match/utils/nnueSelectionUtils";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import {
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "@shogi/ui/primitives/list-row";
import { useEffect, useEffectEvent, useState } from "react";
import { useAccountNnue } from "../../../hooks/useAccountNnue";
import { useCloseOnBack, useReturnFocus } from "../viewer/useOverlay";
import { useEvaluator } from "./useEvaluator";

interface EvaluatorDialogProps {
    /** 検討を始めようとして、まだ 1 つも選んでいない。 */
    first: boolean;
    onClose: () => void;
    onChoose: () => void;
}

function EvaluatorDialog({ first, onClose, onChoose }: EvaluatorDialogProps) {
    const { manager, listed, current, obtain, asking, dialog } = useEvaluator();
    const { nnueList, presetConfigs, isPresetsLoading, setAnalysisNnueSelection } = manager;
    const account = useAccountNnue();
    const [managing, setManaging] = useState(false);
    const [failed, setFailed] = useState(false);
    const [chosen, setChosen] = useState(false);
    const open = !managing && !asking;
    useCloseOnBack(open, onClose);
    const focus = useReturnFocus();

    // 選んだものを残すのは描画の後なので、それを待ってから閉じる。
    const finish = useEffectEvent(() => {
        onChoose();
        onClose();
    });
    useEffect(() => {
        if (chosen) finish();
    }, [chosen]);

    async function choose(selection: NnueSelection) {
        setFailed(false);
        const found = await obtain(selection, { agreed: first });
        if (found === "failed") setFailed(true);
        if (typeof found === "string") return;
        setAnalysisNnueSelection(found);
        setChosen(true);
    }

    const choices = [
        ...presetConfigs.map((preset) => ({
            selection: { presetKey: preset.presetKey, nnueId: null },
            name: preset.displayName,
            note: presetText(preset).usageLabel,
            size: presetDownloadSize(preset),
        })),
        ...nnueList
            .filter(({ source }) => source !== "preset")
            .map(({ id, displayName }) => ({
                selection: { presetKey: null, nnueId: id },
                name: displayName,
                note: undefined,
                size: 0,
            }))
            .filter(({ selection }) => isNnueSelectionUsable(selection, nnueList)),
    ];
    const unavailable = failed || (listed && !isPresetsLoading && choices.length === 0);

    if (managing) {
        return (
            <NnueLibraryDialog
                open
                onOpenChange={() => setManaging(false)}
                manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                fallbackIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                account={account}
            />
        );
    }
    return (
        <>
            {dialog}
            <Dialog open={open} onOpenChange={onClose}>
                <DialogContent className="max-w-sm p-4 sm:p-6" {...focus}>
                    <DialogHeader className="mb-2 flex-row items-center justify-between space-y-0">
                        <DialogTitle>{t("bookPage.evaluator.title")}</DialogTitle>
                        <DialogClose asChild>
                            <CloseIconButton className="size-10" />
                        </DialogClose>
                    </DialogHeader>
                    {first && !unavailable && (
                        <p className="mb-2 text-sm text-wafuu-sumi-light">
                            {t("bookPage.evaluator.first")}
                        </p>
                    )}
                    {unavailable && (
                        <p role="alert" className="text-sm text-destructive">
                            {t("bookPage.analyze.noEvaluator")}
                        </p>
                    )}
                    <ListRows>
                        {choices.map(({ selection, name, note, size }) => {
                            const isCurrent =
                                current !== null && isSameNnueSelection(selection, current);
                            const isHere = isNnueSelectionUsable(selection, nnueList);
                            return (
                                <ListRow key={selection.presetKey ?? selection.nnueId}>
                                    <button
                                        type="button"
                                        aria-pressed={isCurrent && isHere}
                                        className={listRowTargetClassName}
                                        onClick={() => void choose(selection)}
                                    >
                                        <ListRowText title={name} meta={note} />
                                        <span className="shrink-0 text-sm text-wafuu-sumi-light tabular-nums">
                                            {isHere
                                                ? isCurrent && t("bookPage.evaluator.using")
                                                : formatFileSize(size)}
                                        </span>
                                        <NextIcon className="size-3.5 shrink-0 text-wafuu-sumi-light" />
                                    </button>
                                </ListRow>
                            );
                        })}
                    </ListRows>
                    <button
                        type="button"
                        // 選ぶのは上の行。青い字にすると、こちらだけが押せるように見える。
                        className="mt-2 min-h-10 self-start rounded-sm text-sm text-wafuu-sumi-light underline underline-offset-2 hover:text-wafuu-sumi focus-visible:focus-ring"
                        onClick={() => setManaging(true)}
                    >
                        {t("bookPage.evaluator.manage")}
                    </button>
                </DialogContent>
            </Dialog>
        </>
    );
}

/**
 * 検討に使う AI を選ぶ画面と、それを開く関数。`onChoose` は、選んだ AI が端末にそろったとき。`first` は、
 * 検討を始めるために選んだこと。検討の途中で選ぶと、読んでいる局面を選んだ AI で読み直す。
 */
export function useEvaluatorDialog(onChoose: (first: boolean) => void) {
    const [opened, setOpened] = useState<"menu" | "first" | null>(null);
    return {
        openEvaluators: () => setOpened("menu"),
        askEvaluator: () => setOpened("first"),
        evaluatorDialog: opened && (
            <EvaluatorDialog
                first={opened === "first"}
                onClose={() => setOpened(null)}
                onChoose={() => onChoose(opened === "first")}
            />
        ),
    };
}
