import { NnueError } from "@shogi/app-core";
import { toEngineCommandError } from "@shogi/engine-client";
import { describe, expect, it } from "vitest";
import { getLayerStacksErrorMessage, getNnueErrorMessage } from "./nnueErrorMessage";

describe("getNnueErrorMessage", () => {
    it("原因がコード付きのコマンドの失敗なら、その理由を出す", () => {
        const cause = toEngineCommandError({ code: "evaluatorInUseByToolsJob", message: "in use" });
        const error = new NnueError("NNUE_DELETE_FAILED", "delete failed", cause);
        expect(
            getLayerStacksErrorMessage(new NnueError("NNUE_STORAGE_FAILED", "save failed", cause)),
        ).toBe(getNnueErrorMessage(error));
        expect(getNnueErrorMessage(error)).toBe(
            "ツールの実行中のジョブが使っている評価関数は、変更も削除もできません",
        );
    });

    it("原因に理由の文が無ければ、失敗の種類の文を出す", () => {
        const error = new NnueError("NNUE_DELETE_FAILED", "delete failed", new Error("disk"));
        expect(getNnueErrorMessage(error)).not.toBe("disk");
        expect(getNnueErrorMessage(new NnueError("NNUE_DELETE_FAILED", "delete failed"))).toBe(
            getNnueErrorMessage(error),
        );
    });
});
