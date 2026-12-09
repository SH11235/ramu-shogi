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
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.nnue.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title={t("seo.feature.nnue.label")} />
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
