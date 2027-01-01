import type { KifuTree } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { StudyPositionEditor } from "@shogi/ui";
import { studyErrorText } from "@shogi/ui/study/errors";
import {
    getRouteApi,
    useCanGoBack,
    useLocation,
    useNavigate,
    useRouter,
} from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { alertDialog } from "../../components/AppDialogs";
import { HeaderNav } from "../../components/HeaderNav";
import { PageHeader } from "../../components/PageHeader";
import {
    clearStudyPosition,
    keepStudyPosition,
    readStudyPosition,
} from "../../lib/studyPositionDraft";
import { createWebEngineOptions } from "../../platform/wasm-engine-client";

const routeApi = getRouteApi("/studies/position");

/** 研究ノートの「局面を並べて作る」。並べた局面から、新しいノートを作って開く。 */
export function StudyPositionPage(): ReactElement {
    const { from } = routeApi.useSearch();
    const navigate = useNavigate();
    const router = useRouter();
    const canGoBack = useCanGoBack();
    const [engineOptions] = useState(createWebEngineOptions);
    // 移り始めると行き先のキーに変わるので、開いたときのキーを使う。
    const [entryKey] = useState(useLocation().state.__TSR_key);
    const [initialSfen] = useState(() => readStudyPosition(entryKey));
    const sfenRef = useRef<string | null>(initialSfen ?? null);
    const isShownRef = useRef(true);
    useEffect(() => {
        isShownRef.current = true;
        return () => {
            isShownRef.current = false;
        };
    }, []);

    const keepPosition = (sfen: string | null) => {
        // 読み込んだ局面のままなら、ノートにした後の控えであることも残す。
        if (sfen === sfenRef.current) return;
        sfenRef.current = sfen;
        if (sfen === null) clearStudyPosition();
        else keepStudyPosition(sfen);
    };
    const cancel = (discards: boolean) => {
        // 前に並べた局面を読み込み終える前にやめたときは、その控えを残す。
        if (discards) clearStudyPosition();
        if (canGoBack) router.history.back();
        else if (from !== undefined) {
            void navigate({ to: "/studies/$studyId", params: { studyId: from }, replace: true });
        } else void navigate({ to: "/studies", replace: true });
    };
    const create = async (tree: KifuTree) => {
        try {
            // 研究ノートの保存層は大きいので、作るときだけ読み込む。
            const { createStudyFromKifuTree } = await import("../../lib/studyEntry");
            const { studyId } = await createStudyFromKifuTree(tree, {}, {}, "manual");
            if (!isShownRef.current) return;
            if (sfenRef.current !== null) keepStudyPosition(sfenRef.current, entryKey);
            await navigate({ to: "/studies/$studyId", params: { studyId } });
        } catch (error) {
            console.error("[study] 研究ノートを作れませんでした", error);
            if (!isShownRef.current) return;
            void alertDialog({
                title: t("app.play.createStudyError"),
                description: studyErrorText(error),
            });
        }
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label"), to: "/studies" },
                    { label: t("studiesPage.position.breadcrumbLabel") },
                ]}
                right={<HeaderNav />}
            />
            <main className="flex w-full flex-col gap-3 pt-3">
                <StudyPositionEditor
                    engineOptions={engineOptions}
                    manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                    defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                    initialSfen={initialSfen}
                    onPositionChange={keepPosition}
                    onCreate={create}
                    onCancel={cancel}
                />
            </main>
        </>
    );
}
