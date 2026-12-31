import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { PassRightsSettings } from "../types";
import { PassRightsSettingsDialog } from "./PassRightsSettingsDialog";

const onSaved = vi.fn();

const onOpenChange = vi.fn();

function Harness({ initial, locked }: { initial: PassRightsSettings; locked: boolean }) {
    const [value, setValue] = useState(initial);
    return (
        <PassRightsSettingsDialog
            open
            onOpenChange={onOpenChange}
            passRightsSettings={value}
            onChange={(next) => {
                onSaved(next);
                setValue(next);
            }}
            settingsLocked={locked}
        />
    );
}

function renderDialog(settings: Partial<PassRightsSettings> = {}, locked = false) {
    const initial = {
        enabled: true,
        senteInitialCount: 2,
        goteInitialCount: 10,
        confirmDialogThresholdMs: 2500,
        ...settings,
    };
    render(<Harness initial={initial} locked={locked} />);
}

const timeField = () => screen.getByLabelText<HTMLInputElement>("パスの前に確認する残り時間");
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("PassRightsSettingsDialog", () => {
    it("残り時間は秒で見せ、ミリ秒で残す", () => {
        renderDialog();
        expect(timeField().value).toBe("2.5");
        fireEvent.change(timeField(), { target: { value: "10" } });
        expect(onSaved).toHaveBeenLastCalledWith(
            expect.objectContaining({ confirmDialogThresholdMs: 10_000 }),
        );
        fireEvent.change(timeField(), { target: { value: "-3" } });
        expect(onSaved).toHaveBeenLastCalledWith(
            expect.objectContaining({ confirmDialogThresholdMs: 0 }),
        );
    });

    it("打ち直すために消しても値を変えず、離れたら残してある値に戻す", () => {
        renderDialog();
        onSaved.mockClear();
        fireEvent.change(timeField(), { target: { value: "" } });
        expect(timeField().value).toBe("");
        expect(onSaved).not.toHaveBeenCalled();
        fireEvent.blur(timeField());
        expect(timeField().value).toBe("2.5");
    });

    it("初期パス権数は 0 から 10 の間で、押した側だけが変わる", () => {
        renderDialog({ senteInitialCount: 1 });
        expect(button("後手の初期パス権数を増やす").disabled).toBe(true);
        fireEvent.click(button("先手の初期パス権数を減らす"));
        expect(onSaved).toHaveBeenLastCalledWith(
            expect.objectContaining({ senteInitialCount: 0, goteInitialCount: 10 }),
        );
        expect(button("先手の初期パス権数を減らす").disabled).toBe(true);
    });

    it("閉じるボタンで閉じる", () => {
        renderDialog();
        fireEvent.click(button("閉じる"));
        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("送るのは設定の欄だけで、「閉じる」はその外に置く", () => {
        renderDialog();
        expect(timeField().closest(".overflow-y-auto")).toBeTruthy();
        expect(button("閉じる").closest(".overflow-y-auto")).toBeNull();
    });

    it("対局中は、値を変えられない", () => {
        renderDialog({}, true);
        expect(timeField().disabled).toBe(true);
        expect(button("先手の初期パス権数を増やす").disabled).toBe(true);
        expect(button("閉じる").disabled).toBe(false);
    });
});
