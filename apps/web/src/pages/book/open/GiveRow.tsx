import type { BookProgress } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    FolderIcon,
    PasteIcon,
    PictureIcon,
    ShogiPieceIcon,
} from "@shogi/ui/components/line-icons";
import { Button } from "@shogi/ui/primitives/button";
import { useGive } from "../give/context";
import { PasteButton } from "../give/PasteButton";
import { type Failure, FailureLine, Waiting } from "./Waiting";

type Progress = { progress: BookProgress | null } | null;

interface GiveRowProps {
    /** 渡されたものを、見本の定跡で開いている間だけ。 */
    waiting: Progress;
    /** 選んだ定跡ファイルを開いている間だけ。 */
    fileWaiting: Progress;
    /** 開けなかった理由。`of` のボタンの下に出す。 */
    failure: (Failure & { of: keyof typeof FAILURE_CLASS }) | null;
    onPlace: () => void;
    onChooseFile: () => void;
}

const BUTTON_CLASS =
    "relative h-12 gap-1.5 overflow-hidden border-wafuu-sumi-light/50 px-1 shadow-sm md:gap-2 md:landscape:@max-[47rem]:gap-1.5 @[54rem]:text-base [&>svg]:size-5 md:landscape:@max-[47rem]:[&>svg]:size-4";

/** 開けなかった理由を置く列。 */
const FAILURE_CLASS = {
    give: "col-span-full",
    place: "col-span-full md:col-start-3",
    file: "col-span-full md:justify-self-end",
};

/** 自分の棋譜・画像・盤の局面・定跡ファイルから始める入口。 */
export function GiveRow({ waiting, fileWaiting, failure, onPlace, onChooseFile }: GiveRowProps) {
    const { chooseImage } = useGive();
    return (
        <div className="@container">
            {/* 等分すると名前が入らない幅では、名前の長さに合わせて分ける。 */}
            <div className="relative grid grid-cols-[auto_auto] gap-2 max-md:@[21rem]:grid-cols-2 md:grid-cols-[repeat(4,auto)] md:@[43rem]:grid-cols-4 md:landscape:gap-x-4">
                <PasteButton align="start" className={BUTTON_CLASS} icon={<PasteIcon />} />
                <Button
                    variant="outline"
                    className={BUTTON_CLASS}
                    data-usage-action="book.give_image"
                    onClick={() => void chooseImage()}
                >
                    <PictureIcon />
                    {t("bookPage.give.image")}
                </Button>
                <Button variant="outline" className={BUTTON_CLASS} onClick={onPlace}>
                    <ShogiPieceIcon />
                    {t("bookPage.give.place")}
                </Button>
                <Button
                    variant="outline"
                    className={BUTTON_CLASS}
                    data-usage-action="book.open"
                    onClick={onChooseFile}
                >
                    <FolderIcon />
                    {t("bookPage.open.chooseFile")}
                    {fileWaiting && <Waiting progress={fileWaiting.progress} />}
                </Button>
                {waiting && (
                    <div className="absolute inset-x-0 -bottom-2 h-1">
                        <Waiting progress={waiting.progress} />
                    </div>
                )}
                {failure && (
                    <div className={FAILURE_CLASS[failure.of]}>
                        <FailureLine text={failure.text} action={failure.action} />
                    </div>
                )}
            </div>
        </div>
    );
}
