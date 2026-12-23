import { describe, expect, it } from "vitest";
import { cp, createTestStudy } from "./study-test-support";
import {
    advanceStudyPvSession,
    resolveStudyPvWalk,
    type StudyPvSession,
    startStudyPvSession,
    stepStudyPvSession,
    toggleStudyPvSession,
} from "./studyPvWalk";
import { buildStudyStructureTree } from "./studyView";

const { doc, ids } = createTestStudy();
const { tree } = buildStudyStructureTree(doc);
const start = (nodeId: string, pv: string[], from = nodeId) =>
    startStudyPvSession(tree, from, { nodeId, pv, score: cp(50) });
const at = (session: ReturnType<typeof start>, index: number, current = ids[1]) =>
    resolveStudyPvWalk(session && { ...session, index }, tree, current, "japanese");

describe("読み筋を盤でたどる", () => {
    it("1 手進めた所から始め、手数・表記・開始局面からの手順を、その局面のものにする", () => {
        const session = start(ids[1], ["3c3d", "8h2b+", "3a2b"]);
        expect(session?.index).toBe(1);
        expect(at(session, 1)).toMatchObject({ ply: 2, movesFromRoot: ["7g7f", "3c3d"] });
        expect(at(session, 2)?.position.board["2b"]).toMatchObject({ owner: "sente", type: "B" });
        // 直前の手と同じマスへの手は「同」と書く。
        expect(at(session, 3)?.lastLabel).toContain("同");
        expect(at(session, 3)?.position.turn).toBe("sente");
    });

    it("始まりの局面へ戻すと、その局面へ来た手を最後の手にする", () => {
        expect(at(start(ids[1], ["3c3d"]), 0)).toMatchObject({
            ply: 1,
            lastUsi: "7g7f",
            lastLabel: null,
            movesFromRoot: ["7g7f"],
        });
    });

    it("盤で指せない手の手前で切り、1 手も指せなければ始めない", () => {
        expect(start(ids[1], ["3c3d", "5e5d"])?.moves).toEqual(["3c3d"]);
        expect(start(ids[1], ["5e5d"])).toBeNull();
        expect(start(ids[1], [])).toBeNull();
    });

    it("再生は最後の手で止まり、もう一度押すと始まりの局面から再生する。1 手だけの読み筋も同じ", () => {
        const state = ({ index, playing }: StudyPvSession) => ({ index, playing });
        const session = start(ids[1], ["3c3d", "8h2b+"]) as StudyPvSession;
        expect(state(session)).toEqual({ index: 1, playing: true });
        const ended = advanceStudyPvSession(session);
        expect(state(ended)).toEqual({ index: 2, playing: false });
        expect(state(toggleStudyPvSession(ended))).toEqual({ index: 0, playing: true });

        const single = start(ids[1], ["3c3d"]) as StudyPvSession;
        expect(state(single)).toEqual({ index: 1, playing: false });
        const replayed = toggleStudyPvSession(single);
        expect(state(replayed)).toEqual({ index: 0, playing: true });
        expect(state(advanceStudyPvSession(replayed))).toEqual({ index: 1, playing: false });
    });

    it("一時停止した所から続け、手で送ると再生を止める", () => {
        const session = start(ids[1], ["3c3d", "8h2b+", "3a2b"]) as StudyPvSession;
        const paused = toggleStudyPvSession(session);
        expect(paused).toMatchObject({ index: 1, playing: false });
        expect(toggleStudyPvSession(paused)).toMatchObject({ index: 1, playing: true });
        expect(stepStudyPvSession(session, 1)).toMatchObject({ index: 2, playing: false });
        expect(stepStudyPvSession(session, -10)).toMatchObject({ index: 0, playing: false });
    });

    it("1 手前の局面の読み筋も、開いた局面にいる間だけたどれる", () => {
        const session = start(ids[0], ["2g2f"], ids[1]);
        expect(at(session, 1)).toMatchObject({ ply: 1, movesFromRoot: ["2g2f"] });
        expect(at(session, 1, ids[2])).toBeNull();
    });
});
