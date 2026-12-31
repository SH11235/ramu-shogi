import { type BookTree, type BookTreeNode, bookKeyFromPositionText } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { type ReactElement, type ReactNode, type RefCallback, useState } from "react";
import type { MoveDisplayNotation } from "../../notation/moveDisplay";
import { ChoiceGroup } from "../choice-group";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { moveLabel } from "./bookLabels";

/** 一覧に一度に出す数（分かれ目やしおりが多くても、描く量を抑える）。続きはボタンで足す。 */
export const LIST_PAGE = 200;

export function JumpMore({
    count,
    limit,
    onMore,
}: {
    count: number;
    limit: number;
    onMore: () => void;
}) {
    if (count <= limit) return null;
    return (
        <button
            type="button"
            onClick={onMore}
            className="rounded-md border border-border px-2 py-1 hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {t("book.jump.showMoreButton", { count: count - limit })}
        </button>
    );
}

function focusOverlay(element: HTMLElement | null) {
    element?.focus();
}

export function focusPanelOnRowRemoval(button: HTMLButtonElement | null) {
    if (!button) return;
    return () => {
        if (button === document.activeElement)
            button.closest<HTMLElement>("[data-tree-jump]")?.focus({ preventScroll: true });
    };
}

export interface StudyJumpContent {
    nodeIds: readonly string[];
    kind: JumpKind;
    onKindChange: (kind: JumpKind) => void;
    bookmarked: ReadonlySet<number>;
    canAddMoves?: boolean;
    exits: (jump: (id: number) => void) => ReactNode;
}

export type JumpKind = "forks" | "exits" | "bookmarks";

const byPly = (a: BookTreeNode, b: BookTreeNode) =>
    (a.position.ply ?? 0) - (b.position.ply ?? 0) || a.id - b.id;

/** 子が 2 つ以上ある局面。 */
function forkNodes(tree: BookTree): BookTreeNode[] {
    return tree.nodes.filter((node) => node.children.length > 1).sort(byPly);
}

function nodeTitle(tree: BookTree, node: BookTreeNode, notation: MoveDisplayNotation) {
    if (node.parent === null) return t("book.position.startLabel");
    return `${(node.position.ply ?? 1) - 1} ${moveLabel(tree, node, notation)}`;
}

/**
 * 定跡の木の中の局面へ移る欄。分かれ目・出口・しおりの一覧と、局面（SFEN）で探す欄を持つ。
 * 押した局面を選び、欄を閉じる。
 */
export function BookTreeJump({
    tree,
    study,
    column,
    panelRef,
    counts,
    onSelect,
    onClose,
}: {
    tree: BookTree;
    study: StudyJumpContent;
    column?: boolean;
    panelRef?: RefCallback<HTMLElement>;
    /** 手ごとの、その先の手の数。 */
    counts: Int32Array;
    onSelect: (id: number) => void;
    /** 局面を選んで閉じたときは true。 */
    onClose: (selected: boolean) => void;
}): ReactElement {
    const notation = useMoveDisplayNotation();
    const [limit, setLimit] = useState(LIST_PAGE);
    const [query, setQuery] = useState("");
    const [message, setMessage] = useState<string | null>(null);
    const kinds: { value: JumpKind; label: string }[] = [
        { value: "forks", label: t("book.jump.forksTab") },
        { value: "exits", label: t("book.jump.exitsTab") },
        { value: "bookmarks", label: t("book.jump.bookmarksTab") },
    ];

    function jump(id: number) {
        onSelect(id);
        onClose(true);
    }
    function choose(next: JumpKind) {
        study.onKindChange(next);
        setLimit(LIST_PAGE);
    }
    function search() {
        let key: string;
        try {
            key = bookKeyFromPositionText(query);
        } catch {
            setMessage(t("book.jump.invalidPositionError"));
            return;
        }
        const id = tree.firstByKey.get(key);
        if (id !== undefined) {
            setMessage(null);
            jump(id);
        } else setMessage(t("book.jump.positionMissingError"));
    }

    let nodes: BookTreeNode[];
    let detail: (node: BookTreeNode) => ReactNode;
    let empty: string;
    if (study.kind === "forks") {
        nodes = forkNodes(tree);
        detail = (node) =>
            t("book.jump.forkDetail", { branches: node.children.length, moves: counts[node.id] });
        empty =
            tree.nodes.length === 1 && study.canAddMoves
                ? t("study.treeDialog.startMovesHint")
                : t("book.jump.noForksMessage");
    } else if (study.kind === "exits") {
        nodes = [];
        detail = () => null;
        empty = "";
    } else {
        nodes = tree.nodes.filter((node) => study.bookmarked.has(node.id)).sort(byPly);
        detail = () => null;
        empty = t("book.jump.noBookmarksMessage");
    }
    const shown = nodes.slice(0, limit);
    const Panel = column ? "aside" : "div";

    return (
        <Panel
            ref={column ? panelRef : focusOverlay}
            role={column ? undefined : "dialog"}
            data-tree-jump={column ? "column" : "overlay"}
            aria-label={t("book.jump.sectionLabel")}
            tabIndex={-1}
            onKeyDown={(event) => {
                if (!column && event.key === "Escape") {
                    event.stopPropagation();
                    onClose(false);
                }
                // 矢印キーは一覧の中で使う（木の選択を動かす窓のキー操作へ渡さない）。
                if (event.key.startsWith("Arrow")) event.stopPropagation();
            }}
            className={cn(
                "flex min-h-0 flex-col gap-2 border-border bg-background p-2 text-xs text-wafuu-sumi",
                column
                    ? "w-[360px] shrink-0 border-l"
                    : "absolute top-1 right-2 z-30 max-h-[70%] w-80 max-w-[calc(100%-1rem)] rounded-md border shadow-popover",
                !column && "w-[32rem] max-h-[calc(100%-0.5rem)]",
            )}
        >
            <form
                className="flex gap-1"
                onSubmit={(event) => {
                    event.preventDefault();
                    search();
                }}
            >
                <input
                    aria-label={t("book.jump.positionInputLabel")}
                    placeholder={t("book.jump.positionInputPlaceholder")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="min-w-0 flex-1 rounded border border-input bg-transparent px-2 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                    type="submit"
                    disabled={query.trim() === ""}
                    className="rounded-md border border-border px-2 py-1 hover:bg-wafuu-washi-warm disabled:opacity-50"
                >
                    {t("book.jump.findButton")}
                </button>
            </form>
            {message && <output className="text-wafuu-sumi-light">{message}</output>}
            <ChoiceGroup
                size="sm"
                options={kinds}
                value={study.kind}
                onChange={choose}
                className="flex-wrap gap-1"
                optionClassName="px-2 py-1 text-xs"
            />
            {study.kind === "exits" ? (
                study.exits(jump)
            ) : (
                <>
                    {nodes.length === 0 && empty && (
                        <p className="text-wafuu-sumi-light">{empty}</p>
                    )}
                    <ul
                        aria-label={t("book.jump.positionsListLabel")}
                        className="min-h-0 flex-1 overflow-y-auto"
                    >
                        {shown.map((node) => (
                            <li key={study.nodeIds[node.id]}>
                                <button
                                    type="button"
                                    ref={focusPanelOnRowRemoval}
                                    onClick={() => jump(node.id)}
                                    className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
                                >
                                    <span className="min-w-0 flex-1 truncate">
                                        {nodeTitle(tree, node, notation)}
                                    </span>
                                    <span className="shrink-0 text-wafuu-sumi-light">
                                        {detail(node)}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <JumpMore
                        count={nodes.length}
                        limit={limit}
                        onMore={() => setLimit(limit + LIST_PAGE)}
                    />
                </>
            )}
        </Panel>
    );
}
