import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogBody,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "./alert-dialog";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "./dialog";

/** 縦に送る箱のうち、いちばん内側のもの。 */
const scrollerOf = (element: HTMLElement): Element | null => element.closest(".overflow-y-auto");

describe("中の段を持つダイアログ", () => {
    it("Dialog は中の段だけを送り、見出しと決定の行を送る箱の外に置く", () => {
        render(
            <Dialog open>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>設定</DialogTitle>
                    </DialogHeader>
                    <DialogBody className="px-2">
                        <p>中身</p>
                    </DialogBody>
                    <DialogFooter>
                        <button type="button">決定</button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>,
        );
        const body = scrollerOf(screen.getByText("中身"));
        expect(body?.matches("[data-dialog-body].min-h-0.flex-1.px-2")).toBe(true);
        expect(body?.className).not.toMatch(/(^|\s)-?m[xytrbl]?-/);
        expect(screen.getByRole("dialog").className).toContain("[&_[data-dialog-body]]:-m-1");
        // 絶対配置の要素（sr-only の入力欄など）の基準が中の段に無いと、外側の箱まで送れてしまう。
        expect(screen.getByText("中身").closest(".relative")).toBe(body);
        expect(scrollerOf(screen.getByRole("button", { name: "決定" }))).toBeNull();
        expect(scrollerOf(screen.getByRole("heading", { name: "設定" }))).toBeNull();
        expect(screen.getByRole("dialog").className).toContain(
            "has-[[data-dialog-body]]:overflow-hidden",
        );
    });

    it("AlertDialog も中の段を置いたときだけ、箱の高さを画面に収める", () => {
        render(
            <AlertDialog open>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>確認</AlertDialogTitle>
                        <AlertDialogDescription>説明</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogBody>
                        <p>中身</p>
                    </AlertDialogBody>
                    <AlertDialogFooter>
                        <AlertDialogAction>決定</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>,
        );
        const dialog = screen.getByRole("alertdialog");
        expect(scrollerOf(screen.getByText("中身"))?.parentElement).toBe(dialog);
        expect(scrollerOf(screen.getByRole("button", { name: "決定" }))).toBeNull();
        expect(dialog.className).toContain("has-[[data-dialog-body]]:max-h-[calc(100dvh-32px)]");
        expect(dialog.className).toContain("[&_[data-dialog-body]]:-m-1");
    });
});
