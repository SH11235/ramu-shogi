import { t } from "@shogi/i18n";
import { NnueLibrary } from "@shogi/ui";
import type { ReactElement } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { useAccountNnue } from "../../hooks/useAccountNnue";
import {
    createWebSpeedBenchmarkClient,
    getWebWasmMaxThreads,
    webEngineSpeedEnvironment,
} from "../../platform/wasm-engine-client";

const speedSupport = {
    environment: webEngineSpeedEnvironment,
    createBenchmarkClient: createWebSpeedBenchmarkClient,
    maxThreads: getWebWasmMaxThreads(),
};

export default function NnueFilesPage(): ReactElement {
    const account = useAccountNnue();

    return (
        <>
            <PageHeader
                items={[
                    // スマホでは見出しを出さないので、画面の名前を帯で切らずに見せる。
                    { label: t("seo.siteName"), to: "/", hideOnMobile: true },
                    { label: t("seo.feature.nnue.label") },
                ]}
                right={<HeaderNav />}
            />
            {/* 送るのは一覧の中だけにし、ページは送らせない。41px は上の帯（PageHeader）の高さ。 */}
            <PageContainer
                width="wide"
                className="h-[calc(100dvh-41px)] min-h-[260px] gap-2 overflow-hidden py-3 page-fill:gap-3 page-fill:py-4"
            >
                {/* 小さい画面では帯の現在地と同じ文なので、読み上げにだけ残す。 */}
                <PageHeading
                    title={t("seo.feature.nnue.label")}
                    className="sr-only page-fill:not-sr-only"
                />
                <NnueLibrary
                    manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                    fallbackIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                    account={account}
                    speed={speedSupport}
                />
            </PageContainer>
        </>
    );
}
