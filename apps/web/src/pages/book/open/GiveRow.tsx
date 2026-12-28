import type { BookProgress } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    FolderIcon,
    PasteIcon,
    PictureIcon,
    ShogiPieceIcon,
} from "@shogi/ui/components/line-icons";
import { useIsMobile } from "@shogi/ui/components/shogi-match/hooks/useMediaQuery";
import { Button } from "@shogi/ui/primitives/button";
import { useGive } from "../give/context";
import { PasteButton } from "../give/PasteButton";
import { type Failure, FailureLine, Waiting } from "./Waiting";

export type GiveButton = keyof typeof FAILURE_SIDE;

interface GiveRowProps {
    /** `of` のボタンから渡されたものを開いている間だけ。 */
    waiting: { of: GiveButton; progress: BookProgress | null } | null;
    /** 開けなかった理由。`of` のボタンの下に出す。 */
    failure: { of: GiveButton; line: Failure } | null;
    onPlace: () => void;
    onChooseFile: () => void;
}

const BUTTON_CLASS =
    "relative h-12 gap-1.5 overflow-hidden border-wafuu-sumi-light/50 px-1 shadow-sm md:gap-2 md:landscape:@max-[47rem]:gap-1.5 @[54rem]:text-base [&>svg]:size-5 md:landscape:@max-[47rem]:[&>svg]:size-4";

/** 開けなかった理由を、押したボタンの列に寄せる。スマホは 2 列。 */
const FAILURE_SIDE = {
    paste: "",
    image: "max-md:justify-end md:col-start-2",
    place: "md:col-start-3",
    file: "justify-end",
};

/** 自分の棋譜・画像・盤の局面・定跡ファイルから始める入口。 */
export function GiveRow({ waiting, failure, onPlace, onChooseFile }: GiveRowProps) {
    const { chooseImage } = useGive();
    const isPhone = useIsMobile();
    const waitingOn = (button: GiveButton) =>
        waiting?.of === button && <Waiting progress={waiting.progress} />;
    /** 押したボタンのある段の、すぐ後ろに置く。 */
    const failureAfter = (...row: GiveButton[]) =>
        failure &&
        row.includes(failure.of) && (
            // 幅を 0 から広げ、文の長さでボタンの列を押し広げない。
            <FailureLine
                {...failure.line}
                className={cn("col-span-full w-0 min-w-full", FAILURE_SIDE[failure.of])}
            />
        );
    const firstHalf = failureAfter("paste", "image");
    return (
        <div className="@container">
            {/* 等分すると名前が入らない幅では、名前の長さに合わせて分ける。*/}
            <div className="grid grid-cols-[auto_auto] gap-2 max-md:@[21rem]:grid-cols-2 md:grid-cols-[repeat(4,auto)] md:@[43rem]:grid-cols-4 md:landscape:gap-x-4">
                <PasteButton align="start" className={BUTTON_CLASS} icon={<PasteIcon />}>
                    {waitingOn("paste")}
                </PasteButton>
                <Button
                    variant="outline"
                    className={BUTTON_CLASS}
                    data-usage-action="book.give_image"
                    onClick={() => void chooseImage()}
                >
                    <PictureIcon />
                    {t("bookPage.give.image")}
                    {waitingOn("image")}
                </Button>
                {isPhone && firstHalf}
                <Button variant="outline" className={BUTTON_CLASS} onClick={onPlace}>
                    <ShogiPieceIcon />
                    {t("bookPage.give.place")}
                    {waitingOn("place")}
                </Button>
                <Button
                    variant="outline"
                    className={BUTTON_CLASS}
                    data-usage-action="book.open"
                    onClick={onChooseFile}
                >
                    <FolderIcon />
                    {t("bookPage.open.chooseFile")}
                    {waitingOn("file")}
                </Button>
                {!isPhone && firstHalf}
                {failureAfter("place", "file")}
            </div>
        </div>
    );
}
