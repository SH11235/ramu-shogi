import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { PassRightsSettings } from "../types";
import { PassRightsFields } from "./PassRightsFields";

const onSaved = vi.fn();

function Harness({ initial, disabled }: { initial: PassRightsSettings; disabled: boolean }) {
    const [value, setValue] = useState(initial);
    return (
        <PassRightsFields
            settings={value}
            onChange={(next) => {
                onSaved(next);
                setValue(next);
            }}
            disabled={disabled}
        />
    );
}

const renderFields = (settings: Partial<PassRightsSettings> = {}, disabled = false) =>
    render(
        <Harness
            initial={{ enabled: true, senteInitialCount: 2, goteInitialCount: 10, ...settings }}
            disabled={disabled}
        />,
    );

const toggle = () => screen.getByRole<HTMLButtonElement>("switch", { name: "パス権" });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const steps = () => screen.getAllByRole<HTMLButtonElement>("button");

describe("PassRightsFields", () => {
    it("使わないときも回数の欄を残して押せなくし、使うにすると押せる", () => {
        renderFields({ enabled: false, goteInitialCount: 2 });
        expect(steps().map(({ disabled }) => disabled)).toEqual([true, true, true, true]);
        fireEvent.click(toggle());
        expect(onSaved).toHaveBeenLastCalledWith({
            enabled: true,
            senteInitialCount: 2,
            goteInitialCount: 2,
        });
        expect(steps().map(({ disabled }) => disabled)).toEqual([false, false, false, false]);
    });

    it("回数は 0 から 10 の間で、押した側だけが変わる", () => {
        renderFields({ senteInitialCount: 1 });
        expect(button("後手のパス権の回数を増やす").disabled).toBe(true);
        fireEvent.click(button("先手のパス権の回数を減らす"));
        expect(onSaved).toHaveBeenLastCalledWith(
            expect.objectContaining({ senteInitialCount: 0, goteInitialCount: 10 }),
        );
        expect(button("先手のパス権の回数を減らす").disabled).toBe(true);
    });

    it("対局中は、使うかどうかも回数も変えられない", () => {
        renderFields({ goteInitialCount: 2 }, true);
        expect([toggle(), ...steps()].every(({ disabled }) => disabled)).toBe(true);
    });
});
