import { describe, expect, it } from "vitest";
import { normalizeDescribe } from "./describeShape";
import { activeArgs, argBlock, draftToValues, formSections, isSupportedArg } from "./formModel";
import { testArg, testDescription } from "./testSupport";

describe("normalizeDescribe", () => {
    it("そろった定義は、中身を変えずに通す", () => {
        const description = testDescription(
            "shuffle_psv",
            [testArg("input", { ui: { role: "input_file", section: "io" } })],
            ["resume"],
        );
        expect(normalizeDescribe(structuredClone(description))).toEqual(description);
    });

    it("ui・dangers・capabilities が欠けた定義でも落ちず、その引数を指定できない扱いにする", () => {
        const description = normalizeDescribe({
            schema: 1,
            tool: "external_tool",
            command: {
                args: [
                    { id: "no_ui", value: { kind: "string" }, available: true },
                    {
                        id: "no_dangers",
                        value: { kind: "string" },
                        available: true,
                        ui: { role: "plain", gui: "allowed" },
                    },
                    { id: "no_value", available: true, ui: { role: "plain", gui: "allowed" } },
                    {
                        id: "no_available",
                        value: { kind: "string" },
                        ui: { role: "plain", gui: "allowed", dangers: [] },
                    },
                    {
                        id: "fine",
                        value: { kind: "string", max_values: 1 },
                        available: true,
                        ui: { role: "plain", gui: "allowed", dangers: [] },
                    },
                    { value: { kind: "string" } },
                ],
            },
        });
        const args = activeArgs(description);
        expect(args.map((arg) => arg.id)).toEqual([
            "no_ui",
            "no_dangers",
            "no_value",
            "no_available",
            "fine",
        ]);
        expect(args.map(isSupportedArg)).toEqual([false, false, false, false, true]);
        expect(argBlock(args[0], {}, args)).toEqual({ kind: "unsupported" });
        expect(formSections(args).advanced).toHaveLength(5);
        expect(
            draftToValues({ no_ui: "x", no_dangers: "x", no_available: "x", fine: "x" }, args),
        ).toEqual({ fine: "x" });
        expect(description.capabilities.resume).toEqual({ mode: "none", args: [] });
    });
});
