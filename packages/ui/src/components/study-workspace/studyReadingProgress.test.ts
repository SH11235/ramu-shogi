import type { StudyAnalysisResult } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createStudyLiveThrottle,
    createStudyReadingTracker,
    formatStudyElapsed,
    formatStudyNodes,
    formatStudyNps,
    nextStudyClock,
    type StudyReadingSnapshot,
    studyReadingDepth,
    studyReadingNodes,
    studyReadingNps,
    useStudyReadingClock,
} from "./studyReadingProgress";

const candidate = (rank: number, depth: number, move: string) => ({
    rank,
    score: { kind: "cp" as const, value: 10 },
    depth,
    seldepth: null,
    pv: [move],
});

const result = (
    depth: number,
    candidates: ReturnType<typeof candidate>[],
    extra: Partial<StudyAnalysisResult> = {},
): StudyAnalysisResult => ({
    runId: "run",
    completion: "aborted",
    depth,
    nodes: null,
    timeMs: null,
    execution: { threads: null, hashMb: null, parallelWorkers: null },
    candidates,
    ...extra,
});

const snapshot = (overrides: Partial<StudyReadingSnapshot> = {}): StudyReadingSnapshot => ({
    nodeId: "n1",
    depth: null,
    startedAt: 1_000,
    preview: null,
    ...overrides,
});

describe("formatStudyNodes", () => {
    afterEach(() => installSourceTranslatorForTests());
    it.each([
        ["ja", ["9,999 局面", "15 万局面", "1.5 億局面"], "毎秒 510 万局面"],
        ["en", ["9,999 positions", "150K positions", "150M positions"], "5.1M positions/s"],
        ["zh-CN", ["9,999 局面", "15 万局面", "1.5 亿局面"], "每秒 510 万局面"],
        ["zh-TW", ["9,999 局面", "15 萬局面", "1.5 億局面"], "每秒 510 萬局面"],
    ] as const)("%s", async (locale, positions, perSecond) => {
        setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
        expect([9_999, 150_000, 150_000_000].map(formatStudyNodes)).toEqual(positions);
        expect(formatStudyNps(5_100_000)).toBe(perSecond);
    });
});

describe("formatStudyElapsed", () => {
    it("60 秒からは分、60 分からは時間で書く", () => {
        expect(formatStudyElapsed(42_900)).toBe("42 秒");
        expect(formatStudyElapsed(83_000)).toBe("1 分 23 秒");
        expect(formatStudyElapsed(3_725_000)).toBe("1 時間 02 分");
    });
});

describe("studyReadingDepth", () => {
    it("本が揃っていれば読み終えた段 + 1、揃う前はその段。エンジンが送った段があれば深いほう", () => {
        const settled = result(44, [candidate(1, 44, "7g7f"), candidate(2, 44, "2g2f")]);
        expect(studyReadingDepth(snapshot({ preview: settled }))).toBe(45);
        const partial = result(45, [candidate(1, 45, "2g2f"), candidate(2, 44, "7g7f")]);
        expect(studyReadingDepth(snapshot({ preview: partial }))).toBe(45);
        const reported = createStudyReadingTracker();
        reported.push({ depth: 46, currMove: "2g2f" }, 0);
        expect(studyReadingDepth(snapshot({ preview: settled, status: reported.status(0) }))).toBe(
            46,
        );
        expect(studyReadingDepth(snapshot({ depth: 3 }))).toBe(4);
        // MultiPV 3 で 1 本目しか届いていなければ、その段はまだ揃っていない（合法手が 1 つなら揃う）。
        const first = result(45, [candidate(1, 45, "7g7f")]);
        const layer = { runtime: { multiPv: 3 } };
        expect(studyReadingDepth(snapshot({ preview: first, layer }))).toBe(45);
        expect(studyReadingDepth(snapshot({ preview: first, layer }), 1)).toBe(46);
    });
});

describe("createStudyReadingTracker", () => {
    it("時間は戻さず、候補付きの深さは読んでいる段にしない", () => {
        const tracker = createStudyReadingTracker();
        tracker.push({ depth: 45, timeMs: 83_000, nps: 5_100_000 }, 10_000);
        tracker.push({ depth: 45, currMove: "1g1f" }, 10_100);
        tracker.push({ depth: 44, scoreCp: 10, pv: ["7g7f"], timeMs: 82_000 }, 10_200);
        expect(tracker.status(30_000)).toEqual({
            elapsedBeforeMs: 30_000,
            engineTime: { ms: 113_000, at: 10_000 },
            nodes: null,
            nps: 5_100_000,
            depth: 45,
        });
    });

    it("候補より先に届いた局面数を出し、次の段へ進んだら深さを更新する", () => {
        const tracker = createStudyReadingTracker();
        tracker.push({ depth: 45, currMove: "7g7f" }, 0);
        tracker.push({ depth: 45, nodes: 9_000_000, timeMs: 3_000 }, 0);
        expect(studyReadingNodes(snapshot({ status: tracker.status(0, 1_000_000) }))).toBe(
            10_000_000,
        );
        expect(tracker.status(0).depth).toBe(45);
        tracker.push({ depth: 46, nodes: 12_000_000 }, 0);
        expect(tracker.status(0)).toMatchObject({ depth: 46 });
    });

    it("毎秒の局面数が届かなければ、局面数と時間から求める", () => {
        const preview = result(10, [candidate(1, 10, "7g7f")], { nodes: 2_000_000, timeMs: 4_000 });
        expect(studyReadingNps(snapshot({ preview }))).toBe(500_000);
    });
});

describe("nextStudyClock", () => {
    it("エンジンの時間が進んでいれば飛ばし、遅れていれば戻さずに追いつくまで待つ", () => {
        const tracker = createStudyReadingTracker();
        let clock = nextStudyClock(null, snapshot(), 6_000);
        expect(clock?.ms).toBe(5_000);
        tracker.push({ timeMs: 8_000 }, 6_500);
        clock = nextStudyClock(clock, snapshot({ status: tracker.status(0) }), 6_500);
        expect(clock?.ms).toBe(8_000);
        tracker.push({ timeMs: 8_200 }, 9_000);
        const behind = snapshot({ status: tracker.status(0) });
        clock = nextStudyClock({ nodeId: "n1", startedAt: 1_000, ms: 9_500 }, behind, 9_000);
        expect(clock?.ms).toBe(9_500);
        clock = nextStudyClock(clock, behind, 10_500);
        expect(clock?.ms).toBe(9_700);
    });

    it("続けて読んだ区切りは前の区切りまでの時間から進め、止めていた時間は数えない。別の読みは数え直す", () => {
        const before = { nodeId: "n1", startedAt: 1_000, ms: 30_400 };
        const resumed = snapshot({
            startedAt: 90_000,
            status: createStudyReadingTracker().status(30_000),
        });
        expect(nextStudyClock(before, resumed, 90_000)?.ms).toBe(30_400);
        expect(nextStudyClock(before, resumed, 92_000)?.ms).toBe(32_000);
        // 区切りの間は止めておく。
        expect(nextStudyClock(before, snapshot({ startedAt: null }), 99_000)).toBe(before);
        expect(nextStudyClock(before, snapshot({ startedAt: 90_000 }), 91_000)?.ms).toBe(1_000);
        expect(nextStudyClock(before, snapshot({ nodeId: "n2" }), 2_000)?.ms).toBe(1_000);
    });
});

describe("useStudyReadingClock", () => {
    it("非表示中は時計を描き直さず、復帰すると実際の経過時間を表示する", () => {
        vi.useFakeTimers();
        vi.setSystemTime(1000);
        const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
        const view = renderHook(() => useStudyReadingClock(snapshot(), true));
        try {
            act(() => vi.advanceTimersByTime(1000));
            expect(view.result.current).toBe(1000);
            visibility.mockReturnValue(true);
            act(() => {
                document.dispatchEvent(new Event("visibilitychange"));
            });
            act(() => vi.advanceTimersByTime(5000));
            expect(view.result.current).toBe(1000);
            visibility.mockReturnValue(false);
            act(() => {
                document.dispatchEvent(new Event("visibilitychange"));
            });
            expect(view.result.current).toBe(6000);
            act(() => vi.advanceTimersByTime(1000));
            expect(view.result.current).toBe(7000);
        } finally {
            view.unmount();
            visibility.mockRestore();
            vi.useRealTimers();
        }
    });
});

describe("createStudyLiveThrottle", () => {
    it("非表示中に届いた更新は復帰時にまとめ、停止した読みは再表示しない", () => {
        const write = vi.fn();
        const throttle = createStudyLiveThrottle(write, 500);
        const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
        try {
            throttle.request(1000);
            throttle.request(2000);
            expect(write).not.toHaveBeenCalled();
            visibility.mockReturnValue(false);
            document.dispatchEvent(new Event("visibilitychange"));
            expect(write).toHaveBeenCalledTimes(1);
            visibility.mockReturnValue(true);
            throttle.request(Date.now() + 1000);
            throttle.cancel();
            visibility.mockReturnValue(false);
            document.dispatchEvent(new Event("visibilitychange"));
            expect(write).toHaveBeenCalledTimes(1);
        } finally {
            throttle.cancel();
            visibility.mockRestore();
        }
    });
    it("間隔より短く届いた分は、間隔が空いたときに 1 回だけ写す", () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(10_000);
            const write = vi.fn();
            const throttle = createStudyLiveThrottle(write, 500);
            throttle.request(10_000);
            expect(write).toHaveBeenCalledTimes(1);
            throttle.request(10_100);
            throttle.request(10_200);
            expect(write).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(400);
            expect(write).toHaveBeenCalledTimes(2);
            throttle.request(10_600);
            throttle.cancel();
            vi.advanceTimersByTime(1_000);
            expect(write).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
});
