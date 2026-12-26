import { t } from "@shogi/i18n";
import { useClipboardCopy } from "@shogi/ui/hooks/useClipboardCopy";
import { Button } from "@shogi/ui/primitives/button";
import { type ReactNode, useRef } from "react";
import { mergeCommand } from "./command";
import type { AddedFile } from "./useAddedFile";

/** 道具は配布物に無く、リポジトリから作る。その手順の書いてある所。 */
const SOURCE_URL = "https://github.com/SH11235/rshogi#ツールを使う";

function Step({ title, action }: { title: ReactNode; action: ReactNode }) {
    return (
        <div className="flex min-h-10 items-center justify-between gap-3">
            <span>{title}</span>
            {action}
        </div>
    );
}

interface CommandStepsProps {
    base: string;
    merged: string;
    /** 足した手が無ければ null。評価値を伝え直すだけになる。 */
    added: AddedFile | null;
}

/** PC の rshogi の道具で書き出す手順。 */
export function CommandSteps({ base, merged, added }: CommandStepsProps) {
    const text = useRef<HTMLElement>(null);
    const { result, copy } = useClipboardCopy();
    const command = mergeCommand({ base, added: added?.name ?? null, merged });
    const numbered = (n: number, label: string) => (added ? `${n}. ${label}` : label);

    /** 書き込みを断られたら、手で写せるように全部を選んだ状態にする。 */
    function selectAll() {
        if (text.current) getSelection()?.selectAllChildren(text.current);
    }

    return (
        <div className="flex flex-col gap-1 py-2 text-sm">
            {added && (
                <Step
                    title={
                        <>
                            {numbered(1, t("bookPage.export.command.saveAdded"))}
                            <SavedNote added={added} />
                        </>
                    }
                    action={
                        <Button variant="outline" onClick={added.save}>
                            {t("bookPage.export.command.save")}
                        </Button>
                    }
                />
            )}
            <Step
                title={numbered(2, t("bookPage.export.command.run"))}
                action={
                    <Button
                        variant="outline"
                        aria-live="polite"
                        onClick={() => void copy(command, selectAll)}
                    >
                        {result === "copied"
                            ? t("bookPage.export.command.copied")
                            : t("bookPage.export.command.copy")}
                    </Button>
                }
            />
            <code
                ref={text}
                className="block select-all rounded-md bg-wafuu-washi-warm px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap"
            >
                {command}
            </code>
            <a
                href={SOURCE_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center self-start text-wafuu-ai underline"
            >
                {t("bookPage.export.command.source")}
            </a>
        </div>
    );
}

/** 保存の結果。 */
export function SavedNote({ added }: { added: AddedFile }) {
    return (
        <span role="status" className="ml-3 text-xs">
            {added.result === "saved" && (
                <span className="text-wafuu-sumi-light">{t("bookPage.export.saved")}</span>
            )}
            {added.result === "failed" && (
                <span className="text-destructive">{t("bookPage.export.failure.notSaved")}</span>
            )}
        </span>
    );
}
