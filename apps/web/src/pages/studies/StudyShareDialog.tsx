import type { StudyVisibility } from "@shogi/api-contract";
import { t } from "@shogi/i18n";
import type { StudyApiClient } from "@shogi/study-client";
import { Button } from "@shogi/ui/primitives/button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@shogi/ui/primitives/dialog";
import { studyApiErrorText } from "@shogi/ui/study/errors";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";

const visibilityOptions = [
    { value: "private", label: "common.privateVisibilityLabel" },
    { value: "unlisted", label: "studiesPage.share.linkAccessLabel" },
] as const;

type GuestActions = { login: () => void; copyKif: () => Promise<boolean> };

function GuestShareActions({ login, copyKif }: GuestActions): ReactElement {
    const [result, setResult] = useState<"idle" | "copying" | "copied" | "failed">("idle");
    const copy = async (): Promise<void> => {
        setResult("copying");
        try {
            setResult((await copyKif()) ? "copied" : "failed");
        } catch {
            setResult("failed");
        }
    };
    return (
        <div className="flex flex-col gap-2">
            <Button type="button" onClick={login}>
                {t("studiesPage.share.loginButton")}
            </Button>
            <Button
                type="button"
                variant="outline"
                disabled={result === "copying"}
                onClick={() => void copy()}
            >
                {t("study.actionBar.copyKifuButtonLabel", { format: "KIF" })}
            </Button>
            {result === "copied" && <p role="status">{t("games.detail.kifCopied")}</p>}
            {result === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                    {t("study.workspace.copyError")}
                </p>
            )}
        </div>
    );
}

export function StudyShareDialog({
    studyId,
    nodeId = null,
    api,
    unavailableReason,
    guestActions,
    returnFocusTo,
    onClose,
}: {
    studyId: string;
    nodeId?: string | null;
    api: Pick<StudyApiClient, "get" | "setVisibility">;
    unavailableReason: string | null;
    guestActions?: GuestActions;
    /** 閉じたあとにフォーカスを戻す、開いたボタン。 */
    returnFocusTo?: () => HTMLElement | null;
    onClose: () => void;
}): ReactElement {
    const [visibility, setVisibility] = useState<StudyVisibility | null>(null);
    const [isNodeSaved, setIsNodeSaved] = useState(false);
    const [startHere, setStartHere] = useState(false);
    const [notSharable, setNotSharable] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [reloadCount, setReloadCount] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const readVersion = useRef(0);
    const pendingSave = useRef<Promise<unknown> | null>(null);
    const confirmingSave = useRef<{ visibility: StudyVisibility; error: string } | null>(null);

    useEffect(() => {
        if (unavailableReason !== null) return;
        let cancelled = false;
        setVisibility(null);
        setIsNodeSaved(false);
        setNotSharable(null);
        setError(null);
        setStatus(null);
        const loadVisibility = async (): Promise<void> => {
            const version = ++readVersion.current;
            if (pendingSave.current) await pendingSave.current;
            if (cancelled || version !== readVersion.current) return;
            try {
                const result = await api.get(studyId);
                if (cancelled || version !== readVersion.current) return;
                if (result.ok) {
                    const { visibility: current, tree } = result.data.study;
                    setIsNodeSaved(nodeId !== null && Object.hasOwn(tree.nodes, nodeId));
                    const confirmation = confirmingSave.current;
                    setVisibility(current);
                    setNotSharable(null);
                    if (confirmation && current !== confirmation.visibility) {
                        setStatus(null);
                        setError(confirmation.error);
                    } else {
                        setError(null);
                        if (confirmation) setStatus(t("studiesPage.share.savedMessage"));
                    }
                    return;
                }
                if (result.status === 404 || result.status === 410) {
                    setVisibility(null);
                    setNotSharable(
                        result.status === 410
                            ? t("studiesPage.share.deletedMessage")
                            : t("studiesPage.detail.saveToShareHint"),
                    );
                    setError(null);
                    return;
                }
            } catch {
                if (cancelled || version !== readVersion.current) return;
            } finally {
                if (!cancelled && version === readVersion.current) confirmingSave.current = null;
            }
            setVisibility(null);
            setNotSharable(null);
            setStatus(null);
            setError(t("studiesPage.share.loadError"));
        };
        const onFocus = (): void => {
            setStatus(null);
            void loadVisibility();
        };
        const onVisibilityChange = (): void => {
            if (document.visibilityState === "visible") onFocus();
        };
        void loadVisibility();
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            cancelled = true;
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [api, studyId, nodeId, unavailableReason, reloadCount]);

    const changeVisibility = async (next: StudyVisibility): Promise<void> => {
        if (unavailableReason !== null || visibility === null || pendingSave.current) return;
        // 更新前に始めた GET で、保存後の表示を上書きしない。
        readVersion.current += 1;
        setIsSaving(true);
        setError(null);
        setStatus(null);
        const save = api.setVisibility(studyId, { visibility: next }).catch((error: unknown) => ({
            ok: false as const,
            error: { message: error instanceof Error ? error.message : undefined },
        }));
        pendingSave.current = save;
        const result = await save;
        pendingSave.current = null;
        setIsSaving(false);
        if (result.ok) {
            setVisibility(next);
            setStatus(t("studiesPage.share.savedMessage"));
        } else {
            // PUT を待っていた GET と、結果を確かめる GET が重ならないようにする。
            readVersion.current += 1;
            confirmingSave.current = {
                visibility: next,
                error: studyApiErrorText(result.error, t("studiesPage.share.saveError")),
            };
            setVisibility(null);
            setReloadCount((count) => count + 1);
        }
    };

    const disabledReason = unavailableReason ?? notSharable;
    const url = new URL(`/studies/${encodeURIComponent(studyId)}`, window.location.origin);
    if (startHere && isNodeSaved && nodeId !== null) url.searchParams.set("node", `n-${nodeId}`);
    const shareUrl = url.href;
    const copyShareUrl = async (): Promise<void> => {
        setError(null);
        setStatus(null);
        try {
            await navigator.clipboard.writeText(shareUrl);
            setStatus(t("common.shareLinkCopied"));
        } catch {
            setError(t("common.shareLinkCopyError"));
        }
    };

    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open && !isSaving) onClose();
            }}
        >
            <DialogContent
                className="flex w-[min(440px,calc(100%-24px))] flex-col"
                hasDescription
                onCloseAutoFocus={(event) => {
                    const target = returnFocusTo?.();
                    if (!target) return;
                    event.preventDefault();
                    target.focus({ preventScroll: true });
                }}
            >
                <DialogHeader>
                    <DialogTitle>{t("studiesPage.share.heading")}</DialogTitle>
                    <DialogDescription>
                        {disabledReason ?? t("studiesPage.share.description")}
                    </DialogDescription>
                </DialogHeader>
                {disabledReason === null && (
                    <>
                        {visibility === null && !error && (
                            <p role="status">{t("studiesPage.share.loadingMessage")}</p>
                        )}
                        {visibility === null && error && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setReloadCount((count) => count + 1)}
                            >
                                {t("common.reloadAgainButton")}
                            </Button>
                        )}
                        {visibility !== null && (
                            <fieldset className="grid gap-2">
                                <legend className="mb-2 font-semibold text-wafuu-sumi">
                                    {t("studiesPage.share.visibilityHeading")}
                                </legend>
                                {visibilityOptions.map(({ value, label }) => (
                                    <Button
                                        key={value}
                                        type="button"
                                        variant={visibility === value ? "default" : "outline"}
                                        aria-pressed={visibility === value}
                                        disabled={isSaving}
                                        onClick={() => void changeVisibility(value)}
                                    >
                                        {t(label)}
                                    </Button>
                                ))}
                            </fieldset>
                        )}
                        {visibility === "unlisted" && (
                            <div className="grid grid-cols-1 gap-2">
                                <div>
                                    <h3 className="font-semibold text-wafuu-sumi">
                                        {t("studiesPage.share.linkHeading")}
                                    </h3>
                                    <p className="text-sm text-wafuu-sumi-light">
                                        {t("studiesPage.share.linkDescription")}
                                    </p>
                                </div>
                                {nodeId !== null &&
                                    (isNodeSaved ? (
                                        <label className="flex min-h-10 items-center gap-2 text-sm text-wafuu-sumi">
                                            <input
                                                type="checkbox"
                                                checked={startHere}
                                                disabled={isSaving}
                                                onChange={(event) => {
                                                    setStartHere(event.target.checked);
                                                    setStatus(null);
                                                    setError(null);
                                                }}
                                                className="size-4 shrink-0 accent-wafuu-shu"
                                            />
                                            {t("studiesPage.share.startAtPosition")}
                                        </label>
                                    ) : (
                                        <p className="text-xs text-wafuu-sumi-light">
                                            {t("studiesPage.share.positionNotSynced")}
                                        </p>
                                    ))}
                                <div className="flex items-center gap-2">
                                    <input
                                        aria-label={t("studiesPage.share.linkLabel")}
                                        className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                                        value={shareUrl}
                                        readOnly
                                        onFocus={(event) => event.target.select()}
                                    />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="shrink-0"
                                        disabled={isSaving}
                                        onClick={() => void copyShareUrl()}
                                    >
                                        {t("common.copyButton")}
                                    </Button>
                                </div>
                            </div>
                        )}
                        {error && (
                            <p role="alert" className="text-sm text-destructive">
                                {error}
                            </p>
                        )}
                        {status && (
                            <p role="status" className="text-sm text-wafuu-sumi-light">
                                {status}
                            </p>
                        )}
                    </>
                )}
                {unavailableReason !== null && guestActions && (
                    <GuestShareActions {...guestActions} />
                )}
                <DialogFooter>
                    <DialogClose asChild>
                        <Button type="button" variant="outline" disabled={isSaving}>
                            {t("common.closeButton")}
                        </Button>
                    </DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
