import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { PlayerIcon } from "./PlayerIcon";

afterEach(cleanup);

const presetIconUrls = { coco: "https://example.test/coco.jpg" };

describe("AI プリセットのアイコン", () => {
    it("各側の選択を反映し、切替後も相手側の画像を維持する", () => {
        const view = (sente: string) => (
            <ShogiMatchProvider config={{ presetIconUrls, aiPresetKeys: { sente, gote: "coco" } }}>
                <PlayerIcon side="sente" isAI />
                <PlayerIcon side="gote" isAI />
            </ShogiMatchProvider>
        );
        const { rerender } = render(view("ramu"));
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe("/ramu.jpeg");
        expect(screen.getByAltText("後手AI").getAttribute("src")).toBe(presetIconUrls.coco);
        expect(screen.getByAltText("先手AI").getAttribute("crossorigin")).toBeNull();
        expect(screen.getByAltText("後手AI").getAttribute("crossorigin")).toBe("anonymous");
        rerender(view("coco"));
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe(presetIconUrls.coco);
        expect(screen.getByAltText("後手AI").getAttribute("src")).toBe(presetIconUrls.coco);
    });

    it("選択メニューの候補は現在選択中の AI に影響されない", () => {
        render(
            <ShogiMatchProvider config={{ presetIconUrls, aiPresetKeys: { sente: "coco" } }}>
                <PlayerIcon side="sente" isAI presetKey="ramu" />
                <PlayerIcon side="gote" isAI presetKey="coco" />
            </ShogiMatchProvider>,
        );
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe("/ramu.jpeg");
        expect(screen.getByAltText("後手AI").getAttribute("src")).toBe(presetIconUrls.coco);
    });

    it("プリセットなし・未知の AI は、写真や拡大操作のない AI の印を出す", () => {
        render(
            <ShogiMatchProvider
                config={{
                    aiIconUrl: "/app/ramu.jpeg",
                    presetIconUrls,
                    aiPresetKeys: { sente: "coco", gote: "unknown" },
                }}
            >
                <PlayerIcon side="sente" isAI presetKey={null} enableZoom />
                <PlayerIcon side="gote" isAI enableZoom />
            </ShogiMatchProvider>,
        );
        expect(screen.getByRole("img", { name: "先手AI" }).textContent).toBe("AI");
        expect(screen.getByRole("img", { name: "後手AI" }).textContent).toBe("AI");
        expect(document.querySelector("img")).toBeNull();
        expect(screen.queryByRole("button")).toBeNull();
    });

    it.each(["constructor", "__proto__", "toString"])(
        "uses the generic AI mark for inherited photo map key %s",
        (presetKey) => {
            render(
                <ShogiMatchProvider config={{ presetIconUrls }}>
                    <PlayerIcon side="sente" isAI presetKey={presetKey} enableZoom />
                </ShogiMatchProvider>,
            );

            expect(screen.getByRole("img").textContent).toBe("AI");
            expect(document.querySelector("img")).toBeNull();
            expect(screen.queryByRole("button")).toBeNull();
        },
    );

    it("RAMU は設定された写真を使い、URL の指定がなければ同梱画像を使う", () => {
        const { rerender } = render(
            <ShogiMatchProvider config={{ aiIconUrl: "/app/ramu.jpeg" }}>
                <PlayerIcon side="sente" isAI presetKey="ramu" />
            </ShogiMatchProvider>,
        );
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe("/app/ramu.jpeg");
        rerender(
            <ShogiMatchProvider config={{ aiIconUrl: undefined }}>
                <PlayerIcon side="sente" isAI presetKey="ramu" />
            </ShogiMatchProvider>,
        );
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe("/ramu.jpeg");
    });

    it("写真のない COCO を RAMU として表示しない", () => {
        render(
            <ShogiMatchProvider config={{ aiPresetKeys: { sente: "coco" } }}>
                <PlayerIcon side="sente" isAI enableZoom />
            </ShogiMatchProvider>,
        );
        expect(screen.getByRole("img", { name: "先手AI" }).textContent).toBe("AI");
        expect(document.querySelector("img")).toBeNull();
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("明示した写真は使い、人間の先後の印は維持する", () => {
        render(
            <>
                <PlayerIcon side="sente" isAI presetKey={null} aiIconUrl="/local/custom.jpg" />
                <PlayerIcon side="gote" />
            </>,
        );
        expect(screen.getByAltText("先手AI").getAttribute("src")).toBe("/local/custom.jpg");
        expect(screen.getByText("☖").getAttribute("title")).toBe("後手");
    });

    it("拡大表示にも選択された COCO の画像を使用する", () => {
        render(
            <ShogiMatchProvider config={{ presetIconUrls, aiPresetKeys: { sente: "coco" } }}>
                <PlayerIcon side="sente" isAI enableZoom />
            </ShogiMatchProvider>,
        );
        fireEvent.click(screen.getByRole("button", { name: "先手AIを拡大表示" }));
        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByAltText("先手AI").getAttribute("src")).toBe(presetIconUrls.coco);
        expect(within(dialog).getByAltText("先手AI").getAttribute("crossorigin")).toBe("anonymous");
    });
});
