import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { JobMatchResult } from "./JobMatchResult";

it.each([
    [-0, "0.0"],
    [-0.04, "0.0"],
    [-0.06, "-0.1"],
    [0.06, "+0.1"],
] as const)("Elo の差 %s は丸めた後の符号を表示する", (elo_diff, expected) => {
    const analysis = {
        engines: ["a", "b"].map((id) => ({ id, games: 20, wins: 10, losses: 10, draws: 0 })),
        head_to_head: [
            {
                engine_a: "a",
                engine_b: "b",
                done: 20,
                a_wins: 10,
                b_wins: 10,
                draws: 0,
                elo_diff,
                elo_ci95: 152.3,
            },
        ],
        extra: { invalid: false, input_issues: [], completed_games: 20 },
    };
    render(
        <JobMatchResult
            state={{
                analysis,
                summary: null,
                loading: false,
                error: null,
                shapeMismatch: false,
                noGames: false,
                refresh: () => {},
            }}
            order={["a", "b"]}
            active={false}
            live={null}
        />,
    );
    expect(screen.getByText(`${expected} ± 152.3`)).toBeTruthy();
});
