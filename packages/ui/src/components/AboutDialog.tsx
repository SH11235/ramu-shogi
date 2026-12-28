import { t } from "@shogi/i18n";
/**
 * ライセンス・アプリ情報表示ダイアログ
 *
 * GPL-3.0ライセンス表示とNNUEファイルに関する注意書きを表示
 */

import type { ReactElement } from "react";
import { CloseIconButton } from "./close-icon-button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "./dialog";
import { SECTION_TITLE_CLASS } from "./heading-styles";

interface AboutDialogProps {
    /** ダイアログを開くかどうか */
    open: boolean;
    /** 開閉状態変更時のコールバック */
    onOpenChange: (open: boolean) => void;
}

const GITHUB_URL = "https://github.com/SH11235/ramu-shogi";
const GPL_URL = "https://www.gnu.org/licenses/gpl-3.0.html";
const SHOGI_IMAGES_URL = "https://sunfish-shogi.github.io/shogi-images";
const SHOGI_IMAGES_AUTHOR_URL = "https://github.com/sunfish-shogi";
/** 盤の画像の読み取りに使うモデルの、素材と利用条件。 */
const BOARD_READER_LINKS = [
    [
        "Ryoko 1-Kanji",
        "https://github.com/WandererXII/lishogi/tree/845d48358bc7be19703ccd461c6233e2fcf53d26/ui/%40build/pieces/assets/standard/ryoko_1kanji",
    ],
    ["shogi-pieces", "https://github.com/Ka-hu/shogi-pieces/tree/3a7643b"],
    ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"],
] as const;

/**
 * このアプリについて / ライセンス情報ダイアログ
 */
export function AboutDialog({ open, onOpenChange }: AboutDialogProps): ReactElement {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[min(480px,calc(100%-24px))]">
                {/* ヘッダー */}
                <DialogHeader className="flex flex-row items-center justify-between">
                    <DialogTitle>{t("uiMisc.about.dialogTitle")}</DialogTitle>
                    <DialogClose asChild>
                        <CloseIconButton />
                    </DialogClose>
                </DialogHeader>

                {/* コンテンツ */}
                <div className="flex flex-col gap-6 mt-4">
                    {/* アプリ名 */}
                    <div className="text-center">
                        <h2 className={SECTION_TITLE_CLASS}>Ramu Shogi</h2>
                    </div>

                    {/* ライセンス情報 */}
                    <section className="space-y-2">
                        <h3 className="font-semibold text-wafuu-sumi">
                            {t("uiMisc.about.licenseHeading")}
                        </h3>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("uiMisc.about.licenseDescription")}
                        </p>
                        <div className="flex flex-col gap-1 text-sm">
                            <a
                                href={GITHUB_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                            >
                                {t("uiMisc.about.sourceCodeLink")}
                            </a>
                            <a
                                href={GPL_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                            >
                                {t("uiMisc.about.fullLicenseLink")}
                            </a>
                        </div>
                    </section>

                    {/* NNUEファイルに関する注意 */}
                    <section className="space-y-2">
                        <h3 className="font-semibold text-wafuu-sumi">
                            {t("uiMisc.about.nnueHeading")}
                        </h3>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("uiMisc.about.nnueDescription")}
                        </p>
                    </section>

                    {/* 駒画像のクレジット */}
                    <section className="space-y-2">
                        <h3 className="font-semibold text-wafuu-sumi">
                            {t("uiMisc.about.pieceImagesHeading")}
                        </h3>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("uiMisc.about.pieceImagesCredit")}
                        </p>
                        <div className="flex flex-col gap-1 text-sm">
                            <a
                                href={SHOGI_IMAGES_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                            >
                                Shogi Images
                            </a>
                            <a
                                href={SHOGI_IMAGES_AUTHOR_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary hover:underline"
                            >
                                sunfish-shogi (GitHub)
                            </a>
                        </div>
                    </section>

                    {/* 盤の画像の読み取りのクレジット */}
                    <section className="space-y-2">
                        <h3 className="font-semibold text-wafuu-sumi">
                            {t("uiMisc.about.boardReaderHeading")}
                        </h3>
                        <p className="text-sm text-wafuu-sumi-light">
                            {t("uiMisc.about.boardReaderCredit")}
                        </p>
                        <div className="flex flex-col gap-1 text-sm">
                            {BOARD_READER_LINKS.map(([name, href]) => (
                                <a
                                    key={href}
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary hover:underline"
                                >
                                    {name}
                                </a>
                            ))}
                        </div>
                    </section>

                    {/* 英語版 */}
                    <section className="space-y-2 pt-4 border-t border-border">
                        <h3 className="font-semibold text-wafuu-sumi">License</h3>
                        <p className="text-sm text-wafuu-sumi-light">
                            This application is licensed under the GNU General Public License v3.0.
                        </p>
                        <p className="text-sm text-wafuu-sumi-light">
                            Uploaded NNUE files are user-provided content. Their licenses are not
                            managed or verified by this application. Please ensure you have the
                            right to use the NNUE file.
                        </p>
                        <p className="text-sm text-wafuu-sumi-light">
                            Piece images are provided by sunfish-shogi under CC0 1.0 Universal
                            (Public Domain).
                        </p>
                    </section>
                </div>
            </DialogContent>
        </Dialog>
    );
}
