import { createInitialPositionState, createKifuTree, type KifuTree } from "@shogi/app-core";
import type { StudyPositionEditor } from "@shogi/ui";
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let editor: ComponentProps<typeof StudyPositionEditor>;
let search: { from?: string };
let canGoBack: boolean;
let entryKey: string;
const navigate = vi.fn(async () => {});
const back = vi.fn();
const createStudyFromKifuTree = vi.fn();
const alertDialog = vi.fn(async () => {});

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useSearch: () => search }),
    useCanGoBack: () => canGoBack,
    useLocation: () => ({ state: { __TSR_key: entryKey } }),
    useNavigate: () => navigate,
    useRouter: () => ({ history: { back } }),
}));
vi.mock("@shogi/ui", () => ({
    StudyPositionEditor: (props: ComponentProps<typeof StudyPositionEditor>) => {
        editor = props;
        return null;
    },
}));
vi.mock("../../lib/studyEntry", () => ({
    createStudyFromKifuTree: (...args: unknown[]) => createStudyFromKifuTree(...args),
}));
vi.mock("../../components/AppDialogs", () => ({
    alertDialog: (...args: unknown[]) => alertDialog(...(args as [])),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../platform/wasm-engine-client", () => ({ createWebEngineOptions: () => [] }));

const { StudyPositionPage } = await import("./StudyPositionPage");

const TWO_KINGS = "4k4/9/9/9/9/9/9/9/4K4 b - 1";
const tree: KifuTree = createKifuTree(createInitialPositionState(), "startpos");

/** 開き直す。`key` を変えると、履歴の別の場所で新しく開いたことになる。 */
const open = (key = entryKey) => {
    cleanup();
    entryKey = key;
    return render(<StudyPositionPage />);
};

describe("研究ノートの局面を並べる画面", () => {
    beforeEach(() => {
        sessionStorage.clear();
        search = {};
        canGoBack = true;
        entryKey = "first";
        createStudyFromKifuTree.mockReset().mockResolvedValue({ studyId: "new-study" });
        for (const mock of [navigate, back, alertDialog]) mock.mockClear();
    });

    it("並べた局面は開き直しても残り、平手に戻すかやめると残らない", () => {
        open();
        expect(editor.initialSfen).toBeUndefined();
        editor.onPositionChange?.(TWO_KINGS);
        open();
        expect(editor.initialSfen).toBe(TWO_KINGS);
        editor.onPositionChange?.(null);
        open();
        expect(editor.initialSfen).toBeUndefined();
        editor.onPositionChange?.(TWO_KINGS);
        editor.onCancel(true);
        open();
        expect(editor.initialSfen).toBeUndefined();
    });

    it("前に並べた局面を読み込み終える前にやめても、その局面は残る", () => {
        open();
        editor.onPositionChange?.(TWO_KINGS);
        open();
        editor.onCancel(false);
        open();
        expect(editor.initialSfen).toBe(TWO_KINGS);
    });

    it("やめると来た画面へ戻り、直接開いたときは元のノートか一覧へ移る", () => {
        open();
        editor.onCancel(true);
        expect(back).toHaveBeenCalledOnce();
        expect(navigate).not.toHaveBeenCalled();

        canGoBack = false;
        search = { from: "origin" };
        open();
        editor.onCancel(true);
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/studies/$studyId",
            params: { studyId: "origin" },
            replace: true,
        });
        search = {};
        open();
        editor.onCancel(true);
        expect(navigate).toHaveBeenLastCalledWith({ to: "/studies", replace: true });
        expect(back).toHaveBeenCalledOnce();
    });

    it("作ったノートへ移り、戻れば続きを直せて、新しく開けば平手から並べられる", async () => {
        open();
        editor.onPositionChange?.(TWO_KINGS);
        await act(() => editor.onCreate(tree));
        expect(createStudyFromKifuTree).toHaveBeenCalledWith(tree, {}, {}, "manual");
        expect(navigate).toHaveBeenCalledExactlyOnceWith({
            to: "/studies/$studyId",
            params: { studyId: "new-study" },
        });
        open();
        expect(editor.initialSfen).toBe(TWO_KINGS);
        // 開き直した画面が、読み込んだ局面をそのまま知らせても、作り終えた控えのままにする。
        editor.onPositionChange?.(TWO_KINGS);
        open("second");
        expect(editor.initialSfen).toBeUndefined();
    });

    it("作れなければ理由を出して残り、保存を待つ間に離れていたら何も開かない", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        open();
        createStudyFromKifuTree.mockRejectedValueOnce(new Error("保存できません"));
        await act(() => editor.onCreate(tree));
        expect(alertDialog).toHaveBeenCalledOnce();
        expect(navigate).not.toHaveBeenCalled();

        const { unmount } = open();
        const creating = editor.onCreate(tree);
        unmount();
        await creating;
        expect(navigate).not.toHaveBeenCalled();
    });
});
