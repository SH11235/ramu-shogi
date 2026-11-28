// 生成した単体の Wasm を Node で直接動かし、局面を替えても解析の置換表を残すことを確認する。
// node packages/engine-wasm/scripts/test-analysis-session.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
    apply_moves,
    init,
    initSync,
    load_position,
    prepare_analysis,
    release_analysis,
    run_analysis,
    set_event_handler,
    set_option,
} from "../pkg/engine_wasm.js";

initSync({ module: readFileSync(new URL("../pkg/engine_wasm_bg.wasm", import.meta.url)) });
init({ ttSizeMb: 16, threads: 1, multiPv: 1 });
set_option("MaterialLevel", 1);
let infos = [];
set_event_handler((event) => {
    if (event.type === "info") infos.push(event);
});
const budget = { type: "nodes", nodes: 300_000 };

/** 局面を読み込み、新しく読み始めて、最初の info の置換表の使用率と実行 ID を返す。 */
const read = (moves) => {
    release_analysis();
    load_position("startpos", moves);
    infos = [];
    const { runId } = prepare_analysis(false, budget);
    run_analysis(runId);
    const first = infos.find((info) => info.hashfull !== undefined);
    assert.ok(first, "Expected an info with hashfull");
    return { hashfull: first.hashfull, runId };
};

// 局面 A → B → A と読むと、置換表が空にならずに残り、実行 ID は続けて振られる。
const a = read(["7g7f"]);
const b = read(["2g2f"]);
const back = read(["7g7f"]);
assert.equal(a.hashfull, 0, "The first read starts from an empty table");
assert.ok(b.hashfull > 0, "Switching positions keeps the table");
assert.ok(back.hashfull > b.hashfull, "Returning to a read position keeps the table");
assert.ok(a.runId < b.runId && b.runId < back.runId, "Run IDs continue across positions");

// 局面を読み直したあとは、前の局面の続きから読めない。
load_position("startpos", ["5g5f"]);
assert.throws(() => prepare_analysis(true, budget), /analysis session missing/);

// 指し手の途中で失敗したら、局面も準備済みの実行も替えない。
/** 平手の初期局面で先手が指せる手か（先手の駒は 7〜9 段目＝ g・h・i にある）。 */
const isSenteMoveFromStart = (move) => /^[1-9][ghi][1-9][a-i]\+?$/.test(move);
const firstPvMove = () => infos.findLast((info) => info.pv?.length)?.pv[0];
release_analysis();
load_position("startpos", []);
const { runId: pendingRunId } = prepare_analysis(false, budget);
assert.throws(() => apply_moves(["7g7f", "bad"]), /invalid move/);
infos = [];
run_analysis(pendingRunId);
assert.ok(isSenteMoveFromStart(firstPvMove()), "The prepared run still reads the start position");
infos = [];
const { runId: nextRunId } = prepare_analysis(false, budget);
run_analysis(nextRunId);
assert.ok(isSenteMoveFromStart(firstPvMove()), "The position was not changed by the failed moves");

console.log(JSON.stringify({ a, b, back }));
