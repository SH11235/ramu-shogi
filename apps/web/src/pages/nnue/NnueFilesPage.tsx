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
                items={[{ label: "ラム将棋", to: "/" }, { label: "AI（評価関数）" }]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading title="AI（評価関数）" />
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
