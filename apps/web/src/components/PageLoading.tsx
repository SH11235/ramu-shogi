import { t } from "@shogi/i18n";
import { Spinner } from "@shogi/ui/primitives/spinner";
import type { ReactElement } from "react";
import { HeaderNav } from "./HeaderNav";
import { PageContainer } from "./PageContainer";
import { type BreadcrumbItem, PageHeader } from "./PageHeader";
import { PageHeading } from "./PageHeading";
import type { PageFrame } from "./pageFrame";

/** 本文の位置に出す、読み込みを待っている印。 */
export function LoadingIndicator({
    message = t("common.loadingMessage"),
}: {
    message?: string;
}): ReactElement {
    return (
        <div role="status" className="flex items-center gap-2 text-sm text-wafuu-sumi-light">
            {/* 読み上げは隣の文字に任せる（Spinner が自前で持つ読み上げと二重にしない）。 */}
            <Spinner size="sm" label="" aria-hidden="true" className="text-wafuu-sumi-light" />
            <span>{message}</span>
        </div>
    );
}

/** 本文の枠は、読み込み後の画面が `PageContainer` に渡す値と同じにして、本文の位置を揃える。 */
interface PageLoadingProps extends PageFrame {
    items: BreadcrumbItem[];
    /** 開いたあとの画面が本文の先頭に置く見出し (h1)。同じ位置に先に出す。 */
    heading?: string;
    /** 見出しの行を、開いたあとの画面の並びに合わせるクラス。 */
    headingClassName?: string;
    message?: string;
}

/**
 * 画面を開く途中（画面のコードや棋譜を取りに行っている間）の表示。開いたあとの画面と同じヘッダーと
 * 本文の枠を先に出し、読み込みが終わっても見出しや本文の位置が動かないようにする。
 */
export function PageLoading({
    items,
    heading,
    headingClassName,
    message,
    ...frame
}: PageLoadingProps): ReactElement {
    return (
        <>
            <PageHeader items={items} right={<HeaderNav />} />
            <PageContainer {...frame}>
                {heading && <PageHeading title={heading} className={headingClassName} />}
                <LoadingIndicator message={message} />
            </PageContainer>
        </>
    );
}
