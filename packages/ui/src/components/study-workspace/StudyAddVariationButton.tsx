import { t } from "@shogi/i18n";
import { type ReactElement, useState } from "react";
import { Button } from "../button";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import type { StudyPvRequest } from "./StudyCandidatesPanel";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon } from "./StudyIcons";

/** 読み筋を変化として棋譜に足すボタン。アイコンだけでは何が起きるか分からないので、足す前に確かめる。 */
export function StudyAddVariationButton({
    label,
    request,
    onAdd,
}: {
    label: string;
    request: StudyPvRequest;
    onAdd: (request: StudyPvRequest) => void;
}): ReactElement {
    // 読んでいる間は候補が入れ替わるので、確認を開いたときの読み筋を足す。
    const [pending, setPending] = useState<StudyPvRequest | null>(null);
    return (
        <Popover open={pending !== null} onOpenChange={(open) => setPending(open ? request : null)}>
            <PopoverTrigger asChild>
                <StudyIconButton label={label} className="relative">
                    <AddBranchIcon />
                </StudyIconButton>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                collisionPadding={8}
                aria-label={t("study.addVariation.title")}
                className="w-64 p-3"
            >
                <p className="text-sm font-medium text-wafuu-sumi">
                    {t("study.addVariation.title")}
                </p>
                <p className="mt-1 text-xs text-wafuu-sumi-light">
                    {t("study.addVariation.description")}
                </p>
                <div className="mt-3 flex justify-end gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-10 px-3 text-sm"
                        onClick={() => setPending(null)}
                    >
                        {t("common.cancelButton")}
                    </Button>
                    <Button
                        type="button"
                        data-usage-action="study.pv_add_variation"
                        className="h-10 px-3 text-sm"
                        onClick={() => {
                            if (pending) onAdd(pending);
                            setPending(null);
                        }}
                    >
                        {t("study.addVariation.confirmButton")}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
