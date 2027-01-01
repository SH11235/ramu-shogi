/**
 * 貼り付け・ファイルの棋譜テキストを、研究ノートを作る材料にする。
 *
 * 形式の判別と解析は既存の棋譜取り込み（`kifuImport` / `kifParser`）と同じものを使う。
 * 指し手の無い入力（局面だけ）も受け付ける（その局面から検討を始めるノートになる）。指し手が
 * あれば手順の再生で局面も確かめられるが、局面だけのときは確かめる機会が無いので、ここで
 * 局面として成り立つこと（`studyStartPositionError`）を確かめる。
 * 変則ルール（パス権）のパスを含む棋譜も取り込む（研究ノートは、パスを普通の手として扱う）。
 */

import {
    BookSliceError,
    CsaParseError,
    isKingInCheck,
    isStudyUsiMove,
    kifuEvalToStudyScore,
    looksLikeSelfplayJsonl,
    normalizeStudyStartSfen,
    parseBookSlice,
    parseCsaGameRecord,
    parseSelfplayJsonl,
    parseStudySfen,
    type SelfplayJsonlLog,
    SelfplayJsonlParseError,
    STANDARD_STUDY_RULES,
    type StudyImportAnnotation,
    StudyLimitError,
    type StudyMeta,
    studyChildNodeId,
    studyRootNodeId,
} from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import { formatMoveSimple, parseToSquare } from "../../notation/moveDisplay";
import { sidesWithoutKing, validateEditedPosition } from "../shogi-match/utils/boardUtils";
import { csaParseErrorText } from "../shogi-match/utils/csaParseErrorText";
import {
    KIF_SUMMARY,
    type KifMoveData,
    type KifVariation,
    kifStartPly,
    namedKifHandicapSfen,
    numberedKifEnding,
    parseKif,
    parseSfen,
} from "../shogi-match/utils/kifParser";
import { decodeKifuFileBytes, detectKifuTextFormat } from "../shogi-match/utils/kifuImport";

/** 研究ノートを作る材料。`title` は棋譜の見出し・ファイル名から決めた表題（無ければ取り込む側が決める）。 */
export type StudyKifuSource =
    /** CSA 棋譜の全文（対局者名・評価値・読み筋・消費時間ごと取り込む）。 */
    | { kind: "csa"; csa: string; title?: string; meta?: StudyMeta }
    /** 開始局面と本譜の手順（KIF・SFEN）。 */
    | {
          kind: "moves";
          meta?: StudyMeta;
          rootComment?: string;
          comments?: (string | undefined)[];
          title?: string;
          startSfen: string;
          moves: string[];
          /** `moves` と同じ順の、棋譜に付いていた評価値・消費時間。無ければ省略。 */
          annotations?: (StudyImportAnnotation | null)[];
          /** `annotations` の出どころ（`source.kind`）。 */
          sourceKind?: string;
      }
    | {
          kind: "kif";
          meta?: StudyMeta;
          rootComment?: string;
          title?: string;
          startSfen: string;
          moveData: KifMoveData[];
          variations: KifVariation[];
      }
    | { kind: "book"; slice: NonNullable<ReturnType<typeof parseBookSlice>>; title: string }
    /** 連続対局の JSONL（1 局ずつ研究ノートにする）。 */
    | { kind: "selfplay_jsonl"; log: SelfplayJsonlLog; sourceName?: string };

type MoveStudySource = Extract<StudyKifuSource, { kind: "moves" }>;
type KifStudySource = Extract<StudyKifuSource, { kind: "kif" | "moves" }>;

/**
 * 連続対局の JSONL から一度に作るノートの数の上限。局を選ぶ手段が無く全局をノートにするので、
 * ノートの数の上限（`STUDY_LIMITS.studiesPerUser`）より十分小さくしておく。
 */
const MAX_SELFPLAY_GAMES_PER_IMPORT = 50;

function selfplayParseErrorMessage(error: unknown): string {
    if (!(error instanceof SelfplayJsonlParseError)) {
        return error instanceof Error ? error.message : String(error);
    }
    const issue = error.issue;
    switch (issue.code) {
        case "invalidJson":
            return t("core.selfplayImport.invalidJsonError", { line: issue.line });
        case "notObject":
            return t("core.selfplayImport.notObjectError", { line: issue.line });
        case "duplicateMeta":
            return t("core.selfplayImport.duplicateMetaError", { line: issue.line });
        case "missingMoveFields":
            return t("core.selfplayImport.missingMoveFieldsError", { line: issue.line });
        case "duplicateMove":
            return t("core.selfplayImport.duplicateMoveError", {
                line: issue.line,
                gameId: issue.gameId,
                ply: issue.ply,
            });
        case "missingMove":
            return t("core.selfplayImport.missingMoveError", {
                gameId: issue.gameId,
                ply: issue.ply,
            });
        case "missingTurn":
            return t("core.selfplayImport.missingTurnError", {
                gameId: issue.gameId,
                ply: issue.ply,
            });
        case "repeatedTurn":
            return t("core.selfplayImport.repeatedTurnError", {
                gameId: issue.gameId,
                ply: issue.ply,
            });
        case "truncatedGame":
            return t("core.selfplayImport.truncatedGameError", {
                gameId: issue.gameId,
                resultPlies: issue.resultPlies,
                lastPly: issue.lastPly,
            });
    }
}

const selfplaySource = (text: string, sourceName: string | undefined): StudyKifuSource => {
    let log: SelfplayJsonlLog;
    try {
        log = parseSelfplayJsonl(text);
    } catch (error) {
        throw new Error(
            t("study.import.jsonlParseError", {
                detail: selfplayParseErrorMessage(error),
            }),
        );
    }
    if (log.games.length === 0) throw new Error(t("study.import.emptyJsonlError"));
    if (log.games.length > MAX_SELFPLAY_GAMES_PER_IMPORT) {
        throw new Error(
            t("study.import.tooManyGamesError", {
                count: log.games.length,
                limit: MAX_SELFPLAY_GAMES_PER_IMPORT,
            }),
        );
    }
    for (const game of log.games) assertStandardMoves(game.moves, game.gameId);
    return { kind: "selfplay_jsonl", log, ...(sourceName ? { sourceName } : {}) };
};

/**
 * 指し手の無いノートの開始局面が、局面として成り立つかを確かめる。基準は対局画面の局面編集と
 * 同じ（玉は先手・後手それぞれ 1 枚まで、駒は一組の枚数まで）。詰将棋のように片方の玉が無くてもよいが、
 * 両方の玉が無い局面は調べるものが無いので断る。手番でない側の玉に王手が掛かっている局面（直前の手で
 * 王手を放置した、ありえない局面）も断る。二歩などは見ない。
 * 成り立てば null、成り立たなければ理由。
 */
export function studyStartPositionError(startSfen: string): string | null {
    try {
        const position = parseStudySfen(normalizeStudyStartSfen(startSfen));
        if (sidesWithoutKing(position).length === 2) return t("study.import.noKingsError");
        const opponent = position.turn === "sente" ? "gote" : "sente";
        if (isKingInCheck({ ...position, turn: opponent })) {
            return t("study.import.inactiveKingInCheckError");
        }
        return validateEditedPosition(position);
    } catch {
        return t("study.import.unreadablePositionError");
    }
}

/** 局面だけの入力を、研究ノートの材料にする。局面として成り立たなければ断る。 */
const positionOnlySource = (startSfen: string): MoveStudySource => {
    const reason = studyStartPositionError(startSfen);
    if (reason) throw new Error(t("study.import.invalidPositionError", { reason }));
    const normalized = normalizeStudyStartSfen(startSfen);
    // 手数の欄が数でないもの（`… b - 7g7f` のように、指し手が手数の欄に入ったもの）は断る。
    if (!/^[1-9]\d*$/.test(normalized.split(" ")[3] ?? "")) {
        throw new Error(t("study.import.unreadableRecordError"));
    }
    return { kind: "moves", startSfen: normalized, moves: [] };
};

/** CSA の局面の文（`PI`・`P1`〜`P9`・`P+`・`P-`）。 */
const CSA_POSITION_STATEMENT = /^P(?:I|[1-9]|[+-])/;
/**
 * CSA の、指し手ではない文（版・対局者名・棋譜情報・局面・手番・消費時間・終局などの指示）。
 * 決まった形のものだけを認める（`%TORYO +7776FU` のように、うしろに何か続くものは認めない）。
 * 並びは順に: `V`=版、`N+`/`N-`=対局者名、`$`=棋譜情報、`PI`/`P1`〜`P9`/`P+`・`P-`=局面、
 * `+`/`-`=手番、`T`=消費時間、`%`=終局などの指示。
 */
const CSA_NON_MOVE_STATEMENT =
    /^(?:V[\d.]+|N[+-].*|\$[A-Z_]+:.*|PI(?:\d{2}[A-Z]{2})*|P[1-9](?:[+-][A-Z]{2}| \* ?)+|P[+-](?:\d{2}[A-Z]{2})*|[+-]|T\d+|%[A-Z_0-9]+)$/;

/**
 * CSA が「局面だけ」の入力か。局面の文があり、指し手ではない文しか無いとき。
 * それ以外の文がある（指し手らしい行があるのに読めなかった・終局の指示のあとに指し手が続く、
 * など）棋譜は、局面だけの入力としては扱わない（指し手を黙って捨てない）。
 */
export const isCsaPositionOnly = (text: string): boolean => {
    const statements: string[] = [];
    for (const line of text.split(/\r?\n/)) {
        // カンマで文を区切るのは、指し手・手番・消費時間・指示の行だけ（CSA の解析と同じ）。
        // 対局者名や棋譜情報の値にはカンマが入りうるので、行のまま見る。
        const parts = /^[\s]*[-+T%]/.test(line) ? line.split(",") : [line];
        for (const part of parts) {
            const statement = part.trim();
            // `'` から行末まではコメント。
            if (statement.startsWith("'")) break;
            if (statement !== "") statements.push(statement);
        }
    }
    // 終局などの指示（`%〜`）のあとに何か続くものも、局面だけとは扱わない（CSA の解析は
    // 指示のあとを読まないので、そこに書かれた指し手を見落とす）。
    const command = statements.findIndex((statement) => statement.startsWith("%"));
    return (
        statements.some((statement) => CSA_POSITION_STATEMENT.test(statement)) &&
        statements.every((statement) => CSA_NON_MOVE_STATEMENT.test(statement)) &&
        (command < 0 || command === statements.length - 1)
    );
};

/** KIF の「開始局面：〜」の行で、値が局面だけ（`startpos` か、SFEN の 3〜4 欄）のもの。 */
const KIF_START_POSITION_LINE =
    /^開始局面[：:]\s*(?:startpos|(?:sfen\s+)?[^\s]+\s+[bw]\s+[^\s]+(?:\s+\d+)?)$/;
/**
 * 局面だけの入力に併記できる見出し。平手・駒落ちの指定は開始局面として別に確かめる。
 */
const KIF_HEADER_LINE =
    /^(?:手合割[：:]\s*その他\s*$|(?:先手|後手|下手|上手|開始日時|終了日時|棋戦|場所|持ち時間|加算時間|消費時間|戦型|表題)[：:])/;

/** KIF の、指し手ではない行（空行・コメント・決まった見出し・手数の区切り）か。 */
const isKifNonMoveLine = (line: string, startPly: number): boolean => {
    const trimmed = line.trim();
    return (
        trimmed === "" ||
        trimmed.startsWith("#") ||
        trimmed.startsWith("*") ||
        /^手数-+指手-+(?:消費時間-+)?$/.test(trimmed) ||
        numberedKifEnding(trimmed, startPly + 1) !== undefined ||
        numberedKifEnding(trimmed, 1) !== undefined ||
        [startPly, 0].includes(Number(KIF_SUMMARY.exec(trimmed)?.[1])) ||
        KIF_HEADER_LINE.test(trimmed) ||
        KIF_START_POSITION_LINE.test(trimmed) ||
        KIF_BOD_LINE.test(trimmed)
    );
};

/**
 * KIF の局面図（BOD）の行: 持ち駒の欄・筋の番号・枠・9 段の盤・手番・手数。
 * 局面図があれば開始局面が明示されている（KIF の解析は手合割より局面図を優先する）。
 */
const KIF_BOD_LINE =
    /^(?:(?:先手|後手|下手|上手)の持駒[：:].*|[１２３４５６７８９1-9 ]+|\+-+\+|\|[^|\r\n\u2028\u2029]*\|.*|(?:先手|後手|下手|上手)番|手数[＝=]\d.*)$/;
const KIF_BOD_ROW = /^\|.*\|/;
const KIF_HANDICAP_LINE = /^手合割[：:]/;

/** KIF の「手合割：平手」の行（平手の開始局面を明示している）。 */
const KIF_HIRATE_LINE = /^手合割[：:][\s　]*平手[\s　]*$/;

/**
 * KIF が「開始局面だけ」の入力か。開始局面が局面だけの形で明示されている（「開始局面：〜」、
 * または既知の手合割。平手と異なる開始局面を併記したものは認めない）うえで、
 * 指し手ではない行しか無いとき。それ以外の行がある（指し手らしい行があるのに 1 つも読めなかった）棋譜は、
 * 局面だけの入力としては扱わない（指し手を黙って捨てない）。
 */
const isKifPositionOnly = (text: string, startPly: number): boolean => {
    const lines = text.split(/\r?\n/);
    const hasBod = lines.some((line) => KIF_BOD_ROW.test(line.trim()));
    const hasStartPosition =
        hasBod || lines.some((line) => KIF_START_POSITION_LINE.test(line.trim()));
    const hasHirate = !hasBod && lines.some((line) => KIF_HIRATE_LINE.test(line.trim()));
    const hasHandicap = lines.some((line) => namedKifHandicapSfen(line) !== undefined);
    return (
        (hasStartPosition || hasHandicap) !== hasHirate &&
        lines.every(
            (line) =>
                isKifNonMoveLine(line, startPly) ||
                KIF_HIRATE_LINE.test(line.trim()) ||
                namedKifHandicapSfen(line) !== undefined ||
                // 局面図のある KIF の手合割（駒落ちも）は飾りなので、どれでもよい。
                (hasBod && KIF_HANDICAP_LINE.test(line.trim())),
        )
    );
};

const assertStandardMoves = (moves: readonly string[], gameId?: string | number): void => {
    const index = moves.findIndex((move) => !isStudyUsiMove(move));
    if (index >= 0) {
        throw new Error(
            gameId === undefined
                ? t("study.import.invalidMoveError", { ply: index + 1, move: moves[index] })
                : t("study.import.invalidGameMoveError", {
                      game: gameId,
                      ply: index + 1,
                      move: moves[index],
                  }),
        );
    }
};

const KIF_HEADER = /^(表題|棋戦|先手|後手|下手|上手|開始日時|終了日時)[：:](.*)$/;

/** KIF の見出しから表題を決める。「表題」、対局者（「先手 対 後手」）、「棋戦」の順に使う。 */
function kifHeaders(
    text: string,
    source: KifStudySource,
    { inferTitle = true }: { inferTitle?: boolean } = {},
): { title?: string; meta?: StudyMeta } {
    const headers = new Map<string, string>();
    const meta: StudyMeta = {};
    const moves =
        source.kind === "moves" ? source.moves : source.moveData.map((move) => move.usiMove);
    // 途中局面からの KIF は、開始局面からの絶対手数で書くものと、1 手目から数え直すもの
    // （対局画面の KIF コピーなど）がある。最初に合った数え方だけで終局行と結果行を読む。
    let lastPlies = [kifStartPly(source.startSfen) + moves.length, moves.length];
    let endingMove: string | undefined;
    let summaryLine: string | undefined;
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (/^変化[:：]/.test(trimmed)) break;
        const match = KIF_HEADER.exec(trimmed);
        const value = match?.[2].trim();
        if (match && value && !headers.has(match[1])) headers.set(match[1], value);
        for (const lastPly of lastPlies) {
            const ending = numberedKifEnding(trimmed, lastPly + 1);
            if (!ending) continue;
            meta.termination = ending;
            endingMove = `${lastPly + 1} ${ending}`;
            lastPlies = [lastPly];
            break;
        }
        const summary = KIF_SUMMARY.exec(trimmed);
        if (!summary || !lastPlies.includes(Number(summary[1]))) continue;
        lastPlies = [Number(summary[1])];
        summaryLine = trimmed;
        const [, , reason, side, outcome, draw] = summary;
        if (side) {
            const black = side === "先手" || side === "下手";
            meta.result = black === (outcome === "勝ち") ? "WIN_BLACK" : "WIN_WHITE";
        } else if (draw !== "中断") {
            meta.result = "引き分け";
        }
        if (reason || draw) meta.termination = reason || draw;
    }
    // 駒落ちの棋譜は、先手・後手の代わりに下手・上手と書く（下手が先手の側）。
    const sente = headers.get("先手") ?? headers.get("下手");
    const gote = headers.get("後手") ?? headers.get("上手");
    const inferredTitle = sente && gote ? `${sente} 対 ${gote}` : headers.get("棋戦");
    const title = headers.get("表題") ?? (inferTitle ? inferredTitle : undefined);
    if (sente) meta.blackName = sente;
    if (gote) meta.whiteName = gote;
    const playedAt = headers.get("開始日時");
    const finishedAt = headers.get("終了日時");
    if (playedAt) meta.playedAt = playedAt;
    if (finishedAt) meta.finishedAt = finishedAt;
    if (endingMove || summaryLine) {
        const root = studyRootNodeId(
            normalizeStudyStartSfen(source.startSfen),
            STANDARD_STUDY_RULES,
        );
        meta.kifEndingNodeId = moves.reduce(studyChildNodeId, root);
        meta.kifEndingText = [endingMove, summaryLine].filter(Boolean).join("\n");
    }
    return { title, ...(Object.keys(meta).length > 0 && { meta }) };
}

/** CSA の対局者名から表題を決める（両方あるときだけ）。 */
function csaTitle(text: string): string | undefined {
    try {
        const record = parseCsaGameRecord(text);
        const sente = record.senteName?.trim();
        const gote = record.goteName?.trim();
        return sente && gote ? `${sente} 対 ${gote}` : undefined;
    } catch {
        return undefined;
    }
}

/** ファイル名から拡張子を除いたもの。 */
function fileTitle(sourceName: string | undefined): string | undefined {
    return sourceName?.replace(/\.[^.]*$/, "").trim() || undefined;
}

/**
 * 棋譜テキストを判別して、研究ノートの材料にする。失敗時は利用者向けの文言で例外を投げる。
 * `sourceName`（ファイル名など）は、表題の手がかりにし、連続対局の JSONL のノートには出どころとして添える。
 * 表題は、棋譜の見出し（KIF の表題・対局者・棋戦、CSA の対局者）、ファイル名の順に決める。
 */
export function parseKifuTextForStudy(
    input: string | ArrayBuffer,
    sourceName?: string,
): StudyKifuSource {
    try {
        const slice = parseBookSlice(input);
        if (slice)
            return {
                kind: "book",
                slice,
                title: fileTitle(sourceName) ?? `定跡 ${slice.meta.bookSliceMaster}`,
            };
    } catch (error) {
        throw explainImportError(error);
    }
    let text: string;
    if (typeof input === "string") text = input;
    else if (sourceName?.toLowerCase().endsWith(".json")) {
        try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(input);
        } catch {
            throw new Error(t("study.import.utf8ReadError"));
        }
    } else text = decodeKifuFileBytes(input);
    const source = parseKifuSource(text, sourceName);
    if (source.kind === "selfplay_jsonl") return source;
    const format = detectKifuTextFormat(text);
    const headers =
        format === "kif" && (source.kind === "moves" || source.kind === "kif")
            ? kifHeaders(text, source)
            : undefined;
    const title = (format === "csa" ? csaTitle(text) : headers?.title) ?? fileTitle(sourceName);
    return { ...source, ...(title && { title }), ...(headers?.meta && { meta: headers.meta }) };
}

/** 上限を超えた棋譜を取り込もうとしたときの説明。 */
const IMPORT_LIMIT_MESSAGE: Partial<Record<string, SimpleMessageId>> = {
    lineLength: "study.import.lineLengthError",
    nodesPerStudy: "study.import.positionCountError",
    treeBytes: "study.import.fileSizeError",
    commentBytes: "study.import.commentSizeError",
};

const BOOK_SLICE_ERRORS = {
    invalidMove: "core.bookImport.invalidMoveError",
    invalidMoveRank: "core.bookImport.invalidMoveRankError",
    nonconsecutiveMoveRanks: "core.bookImport.nonconsecutiveMoveRanksError",
    invalidEncoding: "core.bookImport.invalidEncodingError",
    pasteChangedLineEndings: "core.bookImport.pasteChangedLineEndingsError",
    exportChangedLineEndings: "core.bookImport.exportChangedLineEndingsError",
    checksumMismatch: "core.bookImport.checksumMismatchError",
    unsupportedVersion: "core.bookImport.unsupportedVersionError",
    invalidSlice: "core.bookImport.invalidSliceError",
    rootPositionMismatch: "core.bookImport.rootPositionMismatchError",
    invalidPosition: "core.bookImport.invalidPositionError",
    invalidRootPath: "core.bookImport.invalidRootPathError",
    duplicatePosition: "core.bookImport.duplicatePositionError",
    invalidScore: "core.bookImport.invalidScoreError",
} satisfies Record<Exclude<BookSliceError["issue"]["code"], "illegalMove">, SimpleMessageId>;

export function explainImportError(error: unknown) {
    if (error instanceof CsaParseError) {
        return new Error(t("study.import.csaParseError", { detail: csaParseErrorText(error) }), {
            cause: error,
        });
    }
    if (error instanceof BookSliceError) {
        const issue = error.issue;
        return new Error(
            issue.code === "illegalMove"
                ? t("core.bookImport.illegalMoveError", {
                      move: formatMoveSimple(
                          issue.move,
                          issue.position.turn,
                          issue.position.board,
                          issue.previousMove ? parseToSquare(issue.previousMove) : undefined,
                      ),
                  })
                : t(BOOK_SLICE_ERRORS[issue.code]),
            { cause: error },
        );
    }
    return error instanceof StudyLimitError
        ? new Error(t(IMPORT_LIMIT_MESSAGE[error.limit] ?? "study.import.genericLimitError"))
        : error;
}

export function parseStudyKifText(text: string): KifStudySource {
    const source = parseKifSource(text, {
        strictMoves: true,
        strictMoveNumbers: true,
        enforceStudyLimits: true,
    });
    return { ...source, ...kifHeaders(text, source, { inferTitle: false }) };
}

function parseKifSource(text: string, options?: Parameters<typeof parseKif>[1]): KifStudySource {
    const result = parseKif(text, options);
    const root = result.rootComment ? { rootComment: result.rootComment } : {};
    if (
        result.moves.length === 0 &&
        result.startSfen &&
        isKifPositionOnly(text, kifStartPly(result.startSfen))
    ) {
        return { ...positionOnlySource(result.startSfen), ...root };
    }
    if (!result.success) {
        throw new Error(result.error ?? t("study.import.kifParseError"));
    }
    assertStandardMoves(result.moves);
    const startSfen = result.startSfen ?? "startpos";
    if (result.variations) {
        for (const { moveData } of result.variations) {
            assertStandardMoves(moveData.map((data) => data.usiMove));
        }
        return {
            kind: "kif",
            startSfen,
            moveData: result.moveData,
            variations: result.variations,
            ...root,
        };
    }
    const annotations = result.moveData.map((data): StudyImportAnnotation | null => {
        const score = kifuEvalToStudyScore(
            { scoreCp: data.evalCp, scoreMate: data.evalMate, normalized: true },
            "sente",
        );
        const pv = data.pv;
        if (score === null && data.elapsedMs === undefined && !pv?.length) return null;
        return {
            score,
            elapsedMs: data.elapsedMs ?? null,
            ...(pv?.length ? { pv } : {}),
        };
    });
    return {
        kind: "moves",
        startSfen,
        moves: result.moves,
        ...root,
        ...(result.moveData.some((move) => move.comment !== undefined)
            ? { comments: result.moveData.map((move) => move.comment) }
            : {}),
        ...(annotations.some((annotation) => annotation !== null)
            ? { annotations, sourceKind: "kif" }
            : {}),
    };
}

function parseKifuSource(text: string, sourceName: string | undefined): StudyKifuSource {
    if (!text.trim()) {
        throw new Error(t("study.import.emptyInputError"));
    }
    if (looksLikeSelfplayJsonl(text)) return selfplaySource(text, sourceName);
    const format = detectKifuTextFormat(text);
    if (format === "csa") {
        let record: ReturnType<typeof parseCsaGameRecord>;
        try {
            record = parseCsaGameRecord(text);
            assertStandardMoves(record.moves);
        } catch (error) {
            throw new Error(t("study.import.csaParseError", { detail: csaParseErrorText(error) }));
        }
        if (record.moves.length === 0) {
            // 見出しだけのもの、指し手らしい行を読めなかったものは、棋譜として読めていない。
            if (!isCsaPositionOnly(text)) {
                throw new Error(t("study.import.csaMovesReadError"));
            }
            const rootComment = record.positionComments?.[0];
            const meta = {
                ...(record.senteName && { blackName: record.senteName }),
                ...(record.goteName && { whiteName: record.goteName }),
                ...(record.playedAt && { playedAt: record.playedAt }),
                ...(record.finishedAt && { finishedAt: record.finishedAt }),
            };
            return {
                ...positionOnlySource(record.startSfen),
                ...(rootComment && { rootComment }),
                ...(Object.keys(meta).length > 0 && { meta }),
            };
        }
        return { kind: "csa", csa: text };
    }
    if (format === "kif") return parseKifSource(text);
    const parsed = parseSfen(text);
    const sfen = parsed.sfen;
    // パスは、大文字で書かれていても小文字にそろえる（保存できるのは小文字の `pass` だけ）。
    const moves = parsed.moves.map((move) => (move.toLowerCase() === "pass" ? "pass" : move));
    // CSA でも KIF でもない入力は SFEN として読む。開始局面として読めなければ、棋譜ではない。
    let isPosition = false;
    try {
        isPosition = sfen !== "" && parseStudySfen(normalizeStudyStartSfen(sfen)) !== null;
    } catch {
        isPosition = false;
    }
    if (!isPosition) {
        throw new Error(t("study.import.unreadableRecordError"));
    }
    if (moves.length === 0) return positionOnlySource(sfen);
    assertStandardMoves(moves);
    return { kind: "moves", startSfen: sfen, moves };
}
