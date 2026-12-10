import { t } from "@shogi/i18n";
import { Spinner } from "@shogi/ui/components/spinner";
import type { ReactElement } from "react";
import { HeaderNav } from "./HeaderNav";
import { PageContainer, type PageContainerWidth } from "./PageContainer";
import { type BreadcrumbItem, PageHeader } from "./PageHeader";
import { PageHeading } from "./PageHeading";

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

interface PageLoadingProps {
    items: BreadcrumbItem[];
    /** 読み込み後の画面と同じ幅にして、本文の位置を揃える。 */
    width?: PageContainerWidth;
    /** 開いたあとの画面が本文の先頭に置く見出し (h1)。同じ位置に先に出す。 */
    heading?: string;
    message?: string;
}

/**
 * 画面を開く途中（画面のコードや棋譜を取りに行っている間）の表示。開いたあとの画面と同じヘッダーと
 * 本文の枠を先に出し、読み込みが終わっても見出しや本文の位置が動かないようにする。
 */
export function PageLoading({ items, width, heading, message }: PageLoadingProps): ReactElement {
    return (
        <>
            <PageHeader items={items} right={<HeaderNav />} />
            <PageContainer width={width}>
                {heading && <PageHeading title={heading} />}
                <LoadingIndicator message={message} />
            </PageContainer>
        </>
    );
}
