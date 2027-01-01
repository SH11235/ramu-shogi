import {
    createStudyBookExport,
    type StudyBookReading,
    type StudyBookRecords,
} from "@shogi/app-core";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";
import { StudyBookExportDialog } from "./StudyBookExportDialog";
import { createTestStudy } from "./study-test-support";

const { doc, ids } = createTestStudy();
const example: StudyBookReading = {
    node: ids[1],
    read_at: "2026-12-02T00:00:00.000Z",
    condition: {
        engine: { kind: "wasm", name: "rshogi", version: "1", sha256: "1".repeat(64) },
        eval_sha256: "2".repeat(64),
        usi_options: {},
        stop: "time",
        nodes_limit: null,
        time_limit_ms: 30_000,
        multipv: 1,
        threads: 2,
        hash_mb: 64,
        draw_value_black: -2,
        draw_value_white: -2,
    },
    result: {
        completion: "completed",
        nodes: 32_000_000,
        time_ms: 30_024,
        depth: 21,
        seldepth: 32,
        bestmove: "3c3d",
        multipv: [{ move: "3c3d", score: { cp: 25 }, depth: 21, pv: ["3c3d", "2g2f"] }],
    },
};
function Example({
    readMoreLocked = false,
    retryQuestionId = null,
}: {
    readMoreLocked?: boolean;
    retryQuestionId?: string | null;
}) {
    const [open, setOpen] = useState(true);
    const [min, setMin] = useState(100_000_000);
    const [exclude, setExclude] = useState(true);
    const [records, setRecords] = useState<StudyBookRecords>({
        readings: [
            example,
            {
                ...example,
                node: ids[2],
                result: { ...example.result, nodes: 12_500_000, bestmove: "2g2f", multipv: [] },
            },
        ],
        human_ok: [ids[1]],
        tree_requests: [ids[2]],
    });
    const labels = ["開始局面", "1手目 ▲７六歩", "2手目 △３四歩", "3手目 ▲２六歩", "4手目 △８四歩"];
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                定跡用に書き出す
            </button>
            <StudyBookExportDialog
                book={createStudyBookExport({
                    doc,

                    records,
                    version: "1",
                    platform: "web",
                    exportedAt: example.read_at,
                    excludePassLines: exclude,
                    minNodes: min,
                })}
                open={open}
                setOpen={setOpen}
                setExclude={setExclude}
                setMin={setMin}
                mark={(id, kind, enabled) =>
                    setRecords((previous) => ({
                        ...previous,
                        [kind]: enabled
                            ? [...previous[kind], id]
                            : previous[kind].filter((item) => item !== id),
                    }))
                }
                position={(id) => {
                    const ply = ids.indexOf(id);
                    return {
                        ply,
                        label: labels[ply] ?? `${ply}手目`,
                        turn: ply % 2 ? "後手" : "先手",
                    };
                }}
                visit={fn(() => setOpen(false))}
                readMoreLocked={readMoreLocked}
                retryQuestionId={retryQuestionId}
                save={fn(() => setOpen(false))}
            />
        </>
    );
}
export default { title: "研究ノート/定跡用に書き出す", component: Example } satisfies Meta<
    typeof Example
>;
export const 確認中: StoryObj<typeof Example> = {};
export const 全体の解析中: StoryObj<typeof Example> = { args: { readMoreLocked: true } };
export const 解き直しの途中: StoryObj<typeof Example> = { args: { retryQuestionId: ids[1] } };
