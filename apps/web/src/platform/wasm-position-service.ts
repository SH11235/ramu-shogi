import {
    type BoardStateJson,
    boardJsonToPositionState,
    type PositionService,
    type PositionState,
    positionStateToBoardJson,
    type ReplayResult,
    type ReplayResultJson,
    type ReplayValidation,
    type ReplayValidationJson,
} from "@shogi/app-core";
import { loadWasmBindings } from "./wasm-bindings";

export const createWasmPositionService = (): PositionService => {
    const toPosition = (json: BoardStateJson): PositionState => boardJsonToPositionState(json);

    return {
        async getInitialBoard(): Promise<PositionState> {
            const wasm = await loadWasmBindings();
            const result = wasm.wasm_get_initial_board() as BoardStateJson;
            return toPosition(result);
        },

        async parseSfen(sfen: string): Promise<PositionState> {
            const wasm = await loadWasmBindings();
            const result = wasm.wasm_parse_sfen_to_board(sfen) as BoardStateJson;
            return toPosition(result);
        },

        async boardToSfen(position: PositionState): Promise<string> {
            const wasm = await loadWasmBindings();
            const payload = positionStateToBoardJson(position);
            const boardToSfen = wasm.wasm_board_to_sfen as (board: BoardStateJson) => string;
            return boardToSfen(payload);
        },

        async getLegalMoves(
            sfen: string,
            moves?: string[],
            options?: { passRights?: { sente: number; gote: number } },
        ): Promise<string[]> {
            const wasm = await loadWasmBindings();
            const result = wasm.wasm_get_legal_moves(sfen, moves ?? undefined, options?.passRights);
            return result as unknown as string[];
        },

        async validateMovesStrict(
            sfen: string,
            moves: string[],
            options?: { passRights?: { sente: number; gote: number } },
        ): Promise<ReplayValidation> {
            const wasm = await loadWasmBindings();
            const result = wasm.wasm_validate_moves_strict(
                sfen,
                moves,
                options?.passRights,
            ) as ReplayValidationJson;
            return { appliedCount: result.appliedCount, error: result.error ?? undefined };
        },

        async replayMovesStrict(
            sfen: string,
            moves: string[],
            options?: { passRights?: { sente: number; gote: number } },
        ): Promise<ReplayResult> {
            const wasm = await loadWasmBindings();
            const result = wasm.wasm_replay_moves_strict(
                sfen,
                moves,
                options?.passRights,
            ) as ReplayResultJson;
            return {
                applied: result.applied,
                lastPly: result.last_ply,
                position: toPosition(result.board),
                error: result.error ?? undefined,
            };
        },
    };
};
