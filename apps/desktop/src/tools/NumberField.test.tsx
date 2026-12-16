import { fireEvent, render, screen } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { groupedDigits, NumberField } from "./NumberField";

function Field({
    initial,
    onChange,
}: {
    initial: string;
    onChange: (value: string) => void;
}): ReactElement {
    const [value, setValue] = useState(initial);
    return (
        <NumberField
            label="対局数"
            value={value}
            onChange={(next) => {
                setValue(next);
                onChange(next);
            }}
        />
    );
}

describe("NumberField", () => {
    it("焦点が外れている間は 3 桁区切り、焦点の間は素の数字で見せる", () => {
        const onChange = vi.fn();
        render(<Field initial="2000000" onChange={onChange} />);
        const input = screen.getByLabelText<HTMLInputElement>("対局数");
        expect(input.value).toBe("2,000,000");
        fireEvent.focus(input);
        expect(input.value).toBe("2000000");
        fireEvent.change(input, { target: { value: "50000000" } });
        expect(onChange).toHaveBeenLastCalledWith("50000000");
        expect(input.value).toBe("50000000");
        fireEvent.blur(input);
        expect(input.value).toBe("50,000,000");
    });

    it("整数でない値と短い数は、入れたままの形で見せる", () => {
        expect(groupedDigits("1000")).toBe("1,000");
        expect(groupedDigits("999")).toBe("999");
        expect(groupedDigits("1.5")).toBe("1.5");
        expect(groupedDigits("12abc")).toBe("12abc");
        expect(groupedDigits("")).toBe("");
        expect(groupedDigits("-2000")).toBe("-2000");
    });
});
