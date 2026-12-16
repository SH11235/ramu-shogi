import { describe, expect, it } from "vitest";
import { normalizeDescribe } from "./describeShape";
import { activeArgs, draftToValues } from "./formModel";
import { deferredText, phaseLabel, warningViews } from "./issueText";
import { jobActions, jobKind, jobKindView } from "./jobState";
import { isPathOption, savedUsiOptions } from "./matchModel";
import {
    liveMatchResults,
    pairResults,
    parseSelfplayAnalysis,
    playerResults,
    sprtVerdict,
} from "./matchResult";
import fixture from "./realTools.fixture.json";

describe("同梱ツールの出力", () => {
    it("シャッフルの入力とチャンクサイズを検証時の値に戻す", () => {
        const args = activeArgs(normalizeDescribe(fixture.describe));
        expect(draftToValues(fixture.values, args)).toEqual(fixture.values);
        expect(fixture.validate.plan.outputs[0].path).toBe(fixture.values.output);
        expect(fixture.validate.deferred_checks.map(deferredText)).toEqual([
            "書き出しの前のメモリの再確認",
        ]);
        expect(warningViews(fixture.warnings)[0].text).toBe("メモリを多く使う設定です。");
    });

    it("途中の勝敗と集計で同じ呼び名を使い、SPRT は試す側の勝敗を出す", () => {
        const { status, result, match_summary: summary } = fixture;
        const order = ["HalfKA", "LayerStacks"];
        expect(jobKind(status)).toBe("running");
        expect(phaseLabel(status.phase)).toBe("対局中");
        expect(liveMatchResults(status.metrics, order)?.players[1]).toMatchObject({
            label: order[1],
            wins: 18,
        });
        expect(jobKindView(jobKind({ state: "finished", outcome: result.outcome })).label).toBe(
            "desktop.toolsState.completedLabel",
        );
        const analysis = parseSelfplayAnalysis(summary.analysis);
        if (!analysis) throw new Error("集計の形式が違います");
        expect(playerResults(analysis, order).map((player) => player.label)).toEqual(order);
        expect(pairResults(analysis, order)[0]).toMatchObject({
            subject: order[1],
            opponent: order[0],
            wins: 20,
            losses: 0,
        });
        expect(sprtVerdict(analysis, summary.partial)).toBe("running");
    });

    it("生成の開始時に lock が取れなかったら続きからの実行を出さない", () => {
        const status = fixture.lockFailure;
        expect(jobKind(status)).toBe("failed");
        expect(
            jobActions(jobKind(status), {
                resumable: status.resumable,
                hasOutput: status.artifacts.length > 0,
            }).primary,
        ).toBe("restart");
    });

    it("登録済みエンジンの相対パスを実行ファイルの場所から解決する", () => {
        const names = ["EvalFile", "EvalDir", "BookDir", "LS_PROGRESS_COEFF"];
        const options = names.map((name) => ({
            name,
            value: "data",
            isPath: isPathOption(name, "string"),
        }));
        expect(savedUsiOptions({ engineDir: "/work/bin", options })).toEqual(
            names.map((name) => `${name}=/work/bin/data`),
        );
    });
});
