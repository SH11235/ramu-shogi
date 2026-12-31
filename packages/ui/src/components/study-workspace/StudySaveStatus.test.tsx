import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
    StudySaveIndicator,
    type StudyWorkspaceSaveStatus,
    studySaveProblem,
} from "./StudySaveStatus";

const LOCAL_STATUS: StudyWorkspaceSaveStatus = {
    state: "local",
    reason: "anonymous",
    limit: null,
    retrying: false,
};
describe("保存の状態", () => {
    const renderWith = (
        status: StudyWorkspaceSaveStatus,
        options: {
            onLogin?: () => void;
            onRetry?: () => void;
            onDiscard?: () => void;
            localOnly?: boolean;
        } = {},
    ) =>
        render(
            <StudySaveIndicator
                status={status}
                onLogin={options.onLogin}
                localOnly={options.localOnly}
                problem={studySaveProblem(status, options)}
            />,
        );
    /** 注意の色の状態を押して、理由と操作を出す。 */
    const openDetails = (name: string) => {
        fireEvent.click(screen.getByRole("button", { name }));
        return screen.getByRole("dialog");
    };
    it("保存先がこの端末だけの環境（Desktop）では、端末と言い、ログインの案内を出さない", () => {
        const view = renderWith(LOCAL_STATUS, { onLogin: vi.fn(), localOnly: true });
        expect(screen.getByText("この端末に保存済み")).toBeTruthy();
        expect(screen.queryByText(/ログインすると/)).toBeNull();
        view.unmount();

        renderWith(
            { state: "error", reason: "storage_failed", limit: null, retrying: false },
            { localOnly: true },
        );
        expect(openDetails("保存に失敗").textContent).toContain("端末への保存に失敗しました");
    });

    it("未ログインでは「ログインするとクラウドにも保存できます」を出し、押すとログインへ進む", () => {
        const onLogin = vi.fn();
        renderWith(LOCAL_STATUS, { onLogin });

        expect(screen.getByText("このブラウザに保存済み")).toBeTruthy();
        fireEvent.click(
            screen.getByRole("button", { name: "ログインするとクラウドにも保存できます" }),
        );
        expect(onLogin).toHaveBeenCalledTimes(1);
    });

    it("送信が断られ続けているときは、押すとブラウザに保存済みであることを出し、再送できる", () => {
        const onRetry = vi.fn();
        renderWith(
            { state: "pending", reason: null, limit: null, retrying: true, stalled: true },
            { onRetry },
        );
        expect(openDetails("クラウドに保存できていません").textContent).toContain(
            "このブラウザには保存済み",
        );
        fireEvent.click(screen.getByRole("button", { name: "もう一度保存する" }));
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("クラウドに保存済み・送信待ちは控えめに出す", () => {
        const view = renderWith({
            state: "synced",
            reason: null,
            limit: null,
            retrying: false,
        });
        expect(screen.getByText("クラウドに保存済み")).toBeTruthy();
        expect(screen.queryByText("ログインするとクラウドにも保存できます")).toBeNull();
        view.unmount();

        renderWith({ state: "pending", reason: null, limit: null, retrying: true });
        expect(screen.getByText("クラウドへ再送待ち")).toBeTruthy();
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("上限超過は、押すと超えた上限を出し、もう一度保存できる", () => {
        const onRetry = vi.fn();
        renderWith(
            { state: "limit_exceeded", reason: null, limit: "nodesPerStudy", retrying: false },
            { onRetry },
        );

        expect(openDetails("クラウドの上限超過").textContent).toContain(
            "局面の数がクラウドの上限を超えたため",
        );
        fireEvent.click(screen.getByRole("button", { name: "もう一度保存する" }));
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it("保存に失敗したときは、黙って失わないよう警告する", () => {
        renderWith({ state: "error", reason: "storage_quota", limit: null, retrying: false });
        expect(openDetails("保存に失敗").textContent).toContain(
            "ブラウザの保存容量が足りず、変更を保存できませんでした",
        );
    });

    it("他の端末で削除されたノートは、このブラウザからも消せる", () => {
        const onDiscard = vi.fn();
        renderWith(
            { state: "error", reason: "deleted_remotely", limit: null, retrying: false },
            { onDiscard },
        );

        expect(openDetails("削除済み").textContent).toContain(
            "このノートは他の端末で削除されました",
        );
        fireEvent.click(screen.getByRole("button", { name: "このブラウザからも消す" }));
        expect(onDiscard).toHaveBeenCalledTimes(1);
    });

    it("コメントの未保存は、ノートの保存の失敗が無いときだけ、状態の代わりに出す", () => {
        const onOpen = vi.fn();
        const view = render(
            <StudySaveIndicator status={LOCAL_STATUS} onOpenUnsavedComment={onOpen} />,
        );
        expect(screen.queryByText("このブラウザに保存済み")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "コメントが未保存" }));
        expect(onOpen).toHaveBeenCalledTimes(1);
        view.unmount();

        const failed: StudyWorkspaceSaveStatus = {
            state: "error",
            reason: "storage_failed",
            limit: null,
            retrying: false,
        };
        render(
            <StudySaveIndicator
                status={failed}
                problem={studySaveProblem(failed)}
                onOpenUnsavedComment={onOpen}
            />,
        );
        expect(screen.queryByRole("button", { name: "コメントが未保存" })).toBeNull();
        expect(screen.getByRole("button", { name: "保存に失敗" })).toBeTruthy();
    });
});
