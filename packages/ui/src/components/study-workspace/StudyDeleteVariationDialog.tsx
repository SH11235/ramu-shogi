import type { KifuTree, StudyDocument } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "../alert-dialog";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { studyMoveLabel, studySubtreeSize, studyVariationLength } from "./studyView";

/**
 * 消す変化に、取り込んだ棋譜の手（対局時の情報つき）が含まれるか。本譜を入れ替えたあとは、
 * 元の対局の手順も変化として消せるので、確認の文面で知らせる。評価値も消費時間も付いて
 * いない棋譜（`source` が無い）では見分けられないので、知らせない。
 */
const subtreeHasSource = (doc: StudyDocument, rootId: string): boolean => {
    const stack = [rootId];
    while (stack.length > 0) {
        const id = stack.pop() as string;
        if (!Object.hasOwn(doc.tree.nodes, id)) continue;
        const stored = doc.tree.nodes[id];
        if (stored.source !== null) return true;
        stack.push(...stored.children);
    }
    return false;
};

/** 変化、または本譜の見ている手から先を消す前の確認。消える手数・局面の数と、取り込んだ棋譜の手が含まれるかを知らせる。 */
export function StudyDeleteVariationDialog({
    doc,
    tree,
    open,
    targetId,
    onMainLine,
    onCancel,
    onConfirm,
    returnFocusTo,
}: {
    doc: StudyDocument;
    tree: KifuTree;
    open: boolean;
    /** 消す手順の最初の手。 */
    targetId: string | null;
    /** 消す手が本譜の手か。 */
    onMainLine: boolean;
    onCancel: () => void;
    onConfirm: () => void;
    returnFocusTo: () => HTMLElement | null;
}): ReactElement {
    const target = targetId ? tree.nodes.get(targetId) : undefined;
    const notation = useMoveDisplayNotation();
    const hasSource = targetId ? subtreeHasSource(doc, targetId) : false;
    const stored = targetId ? doc.tree.nodes[targetId] : undefined;
    const siblings = stored?.parentId ? doc.tree.nodes[stored.parentId]?.children.length : 0;
    const leavesVariation = onMainLine && siblings > 1;
    return (
        <AlertDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
        >
            <AlertDialogContent
                onCloseAutoFocus={(event) => {
                    const target = returnFocusTo();
                    if (!target) return;
                    event.preventDefault();
                    target.focus();
                }}
            >
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {onMainLine
                            ? t("study.moveList.deleteFromMoveTitle")
                            : t("study.deleteVariation.title")}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {target && targetId
                            ? t("study.deleteVariation.details", {
                                  ply: target.ply,
                                  move: studyMoveLabel(tree, targetId, notation),
                                  moves: studyVariationLength(tree, targetId),
                                  positions: studySubtreeSize(tree, targetId),
                                  source: hasSource ? "included" : "none",
                              })
                            : t("study.deleteVariation.description")}
                        {leavesVariation && (
                            <span className="mt-1.5 block">
                                {t("study.moveList.deleteMainLineDescription")}
                            </span>
                        )}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm}>
                        {t("study.deleteVariation.confirmButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
