import { nnueSpeedStore } from "@shogi/app-controller";
import type { NnueMeta, NnueStorage, PresetManifest } from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import manifest from "../../../../../apps/web/nnue/manifest.json";
import { NnueProvider } from "../../providers/NnueContext";
import { NnueLibrary } from "./NnueLibrary";
import type { NnueSpeedSupport } from "./types";

// AI（評価関数）の画面。配布一覧は Web の manifest をそのまま読み、保存先は記憶の中に置く（ダウンロードはしない）。

const presets = (manifest as PresetManifest).presets;
const coco = presets[0];

const speed: NnueSpeedSupport = {
    environment: { engineVersion: "storybook", threaded: true },
    createBenchmarkClient: () => {
        throw new Error("Storybook では測らない");
    },
    maxThreads: 8,
};

const cocoMeta: NnueMeta = {
    id: "coco-local",
    displayName: coco.displayName,
    originalFileName: "coco.bin",
    size: coco.size,
    contentHashSha256: coco.sha256,
    source: "preset",
    presetKey: coco.presetKey,
    createdAt: 1,
    verified: true,
    fvScale: coco.recommendedFvScale,
    format: coco.format as NnueMeta["format"],
};

const addedMeta: NnueMeta = {
    id: "added-local",
    displayName: "my-halfka.nnue",
    originalFileName: "my-halfka.nnue",
    size: 71_000_000,
    contentHashSha256: "added-hash",
    source: "user-uploaded",
    createdAt: 2,
    verified: true,
    fvScale: 24,
    format: {
        architecture: "HalfKA_hm",
        l1Dimension: 1024,
        l2Dimension: 8,
        l3Dimension: 96,
        activation: "CReLU",
        versionHeader: "0x7AF32F16",
    },
};

function memoryStorage(metas: NnueMeta[]): NnueStorage {
    return {
        capabilities: { supportsFileImport: true, supportsPathImport: false, supportsLoad: true },
        save: async () => {},
        delete: async () => {},
        listMeta: async () => [...metas],
        getMeta: async (id) => metas.find((meta) => meta.id === id) ?? null,
        updateMeta: async () => {},
        getUsage: async () => ({
            used: metas.reduce((sum, meta) => sum + meta.size, 0),
            quota: 10_000_000_000,
        }),
        listByContentHash: async (hash) => metas.filter((meta) => meta.contentHashSha256 === hash),
        listByPresetKey: async (key) => metas.filter((meta) => meta.presetKey === key),
    };
}

// 画像の無い配布 AI に Web と同じ画像を出す
const fallbackIconUrl = new URL("../../../../../apps/web/public/ramu.jpeg", import.meta.url).href;

const manifestUrl = URL.createObjectURL(
    new Blob([JSON.stringify(manifest)], { type: "application/json" }),
);

function Page({ metas }: { metas: NnueMeta[] }): ReactElement {
    return (
        <NnueProvider storage={memoryStorage(metas)}>
            <div className="mx-auto max-w-4xl p-4">
                <NnueLibrary
                    manifestUrl={manifestUrl}
                    fallbackIconUrl={fallbackIconUrl}
                    speed={speed}
                />
            </div>
        </NnueProvider>
    );
}

const meta = {
    title: "NNUE/AI（評価関数）",
    component: Page,
} satisfies Meta<typeof Page>;

export default meta;
type Story = StoryObj<typeof meta>;

/** はじめて開いたとき: どの AI も未ダウンロード・未計測 */
export const NotMeasured: Story = {
    name: "未計測",
    args: { metas: [] },
    beforeEach: () => {
        localStorage.clear();
    },
};

/** COCO をダウンロードして測り、自分のファイルも追加したとき */
export const Measured: Story = {
    name: "計測済み・追加した AI あり",
    args: { metas: [cocoMeta, addedMeta] },
    beforeEach: () => {
        localStorage.clear();
        const key = { contentHash: coco.sha256, engineVersion: "storybook", threaded: true };
        nnueSpeedStore.setBenchmark({ ...key, threads: 1 }, 310_000, Date.now());
        nnueSpeedStore.setBenchmark({ ...key, threads: 8 }, 1_240_000, Date.now());
        nnueSpeedStore.addObserved({ ...key, threads: 8 }, 1_180_000);
    },
};

/** 計測済みの COCO の「詳しい情報」を開いたとき */
export const DetailsOpen: Story = {
    name: "詳しい情報を開いた",
    args: Measured.args,
    beforeEach: Measured.beforeEach,
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement);
        // 配布 AI の COCO の行（追加した AI の行の次）を開く
        await waitFor(() => expect(canvas.getAllByText("詳しい情報")).toHaveLength(3));
        await userEvent.click(canvas.getAllByText("詳しい情報")[1]);
        (document.activeElement as HTMLElement | null)?.blur();
    },
};

export const NotMeasuredPhone: Story = {
    ...NotMeasured,
    name: "未計測（スマートフォン）",
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const MeasuredPhone: Story = {
    ...Measured,
    name: "計測済み（スマートフォン）",
    globals: { viewport: { value: "phone", isRotated: false } },
};

export const DetailsOpenPhone: Story = {
    ...DetailsOpen,
    name: "詳しい情報を開いた（スマートフォン）",
    globals: { viewport: { value: "phone", isRotated: false } },
};
