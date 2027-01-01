import { parseStudySfen } from "@shogi/app-core";
import { formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
// 開始局面セレクター
// ローカル対局・オンライン対局で共通使用

import type { ReactElement } from "react";
import { useEffect, useId, useState } from "react";
import { Input } from "./input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { matchStartProblem } from "./shogi-match/utils/boardUtils";

// ─── プリセット定義 ────────────────────────────────────────────────────────────

interface PositionPreset {
    /** API に送信する startSfen 値（"startpos" または "handicap:xxx" または SFEN 文字列） */
    value: string;
    label: SimpleMessageId;
    /** 選択時に表示する補助説明 */
    description?: SimpleMessageId;
}

/** v0.1 プリセット一覧（仕様書 §5.2 準拠） */
export const POSITION_PRESETS: PositionPreset[] = [
    { value: "startpos", label: "preset.position.standardLabel" },
    {
        value: "handicap:bishop",
        label: "preset.position.bishopHandicapLabel",
        description: "preset.position.bishopHandicapDescription",
    },
    {
        value: "handicap:rook",
        label: "preset.position.rookHandicapLabel",
        description: "preset.position.rookHandicapDescription",
    },
    {
        value: "handicap:rook-bishop",
        label: "preset.position.rookBishopHandicapLabel",
        description: "preset.position.rookBishopHandicapDescription",
    },
    {
        value: "custom",
        label: "preset.position.customSfenLabel",
        description: "preset.position.customSfenDescription",
    },
];

const CUSTOM_VALUE = "custom";

export function isPresetStartSfen(value: string | null): boolean {
    return POSITION_PRESETS.some((p) => p.value === value && p.value !== CUSTOM_VALUE);
}

const ONLINE_MAX_START_PLY = 1_000_000;
const ONLINE_MAX_SFEN_LENGTH = 512;

// 盤上と両者の持ち駒を合わせた枚数の上限。サーバーの合法手判定はこれを超える局面を読めない
const PIECE_LIMITS = { P: 18, L: 4, N: 4, S: 4, G: 4, B: 2, R: 2 } as const;

/**
 * オンライン対局で使えない開始局面なら、そのわけを返す。サーバーは使えない局面で部屋を作らず、
 * 待機中の設定変更は黙って捨てるので、送る前に画面で止める。"" はまだ入力されていない印なので対象外
 */
export function onlineStartSfenProblem(value: string): string | null {
    if (value === "" || POSITION_PRESETS.some((p) => p.value !== CUSTOM_VALUE && p.value === value))
        return null;
    const fields = value.trim().split(/\s+/);
    // 手数を省いた「盤面 手番 持ち駒」は、サーバーが 1 手目として受け付ける
    if (fields.length === 3) fields.push("1");
    if (fields.length > 4) return t("preset.position.fieldCountError");
    if (fields.length < 4) return t("preset.position.invalidOnlineSfenError");
    const [board = "", turn, hands = "", ply = ""] = fields;
    const counts =
        value.length <= ONLINE_MAX_SFEN_LENGTH && (turn === "b" || turn === "w")
            ? countPieces(board, hands)
            : null;
    if (!counts) return t("preset.position.invalidOnlineSfenError");
    if (counts.get("K") !== 1 || counts.get("k") !== 1) return t("preset.position.kingCountError");
    const tooMany = Object.entries(PIECE_LIMITS).some(
        ([piece, max]) => (counts.get(piece) ?? 0) + (counts.get(piece.toLowerCase()) ?? 0) > max,
    );
    if (tooMany) return t("preset.position.pieceCountError");
    // サーバーは先頭に 0 の付いた手数や数字以外を書式の誤りとして断る
    if (!/^(0|-?[1-9]\d*)$/.test(ply)) return t("preset.position.invalidOnlineSfenError");
    if (Number(ply) < 1 || Number(ply) > ONLINE_MAX_START_PLY)
        return t("preset.position.plyRangeError", { maxPly: formatNumber(ONLINE_MAX_START_PLY) });
    // サーバーは詰みや相手の玉を取れる局面でも部屋を作るが、始めた瞬間に終わるか反則の手しか無い
    return matchStartProblem(parseStudySfen(fields.join(" ")))?.text ?? null;
}

// 盤上と持ち駒の駒を、成りを外した駒の文字 (先手は大文字、後手は小文字) ごとに数える。
// 書式がサーバーの受け付けない形なら null
function countPieces(board: string, hands: string): Map<string, number> | null {
    const counts = new Map<string, number>();
    const add = (piece: string, n: number) => counts.set(piece, (counts.get(piece) ?? 0) + n);
    const ranks = board.split("/");
    if (ranks.length !== 9) return null;
    for (const rank of ranks) {
        let squares = 0;
        for (const token of rank.match(/\+?./g) ?? []) {
            if (/^[1-9]$/.test(token)) squares += Number(token);
            else if (/^(\+[PLNSBRplnsbr]|[PLNSGBRKplnsgbrk])$/.test(token)) {
                squares += 1;
                add(token.slice(-1), 1);
            } else return null;
        }
        if (squares !== 9) return null;
    }
    if (hands === "-") return counts;
    // サーバーは同じ駒を 2 度書いた持ち駒を受け付けない
    const seen = new Set<string>();
    let consumed = "";
    for (const [token, n, piece] of hands.matchAll(/([1-9]\d*)?([RBGSNLPrbgsnlp])/g)) {
        if (seen.has(piece)) return null;
        seen.add(piece);
        add(piece, n ? Number(n) : 1);
        consumed += token;
    }
    return consumed === hands ? counts : null;
}

// ─── バリデーション ────────────────────────────────────────────────────────────

function validateCustomSfen(sfen: string): string | null {
    if (!sfen.trim()) return t("preset.position.emptySfenError");

    // SFEN形式: 「盤面 手番 持駒 手数」をスペース区切りで
    const parts = sfen.trim().split(/\s+/);
    // USI の position コマンドや棋譜ソフトの出力をそのまま貼ると、先頭の sfen や後ろの moves が付く
    if (parts[0] === "position" || parts[0] === "sfen" || parts.includes("moves"))
        return t("preset.position.fieldCountError");
    if (parts.length < 3) return t("preset.position.invalidSfenError");

    const [board, turn] = parts;

    // 盤面: スラッシュで9段に分かれていること
    const rows = board.split("/");
    if (rows.length !== 9) return t("preset.position.invalidBoardError");

    // 手番: b（先手）または w（後手）
    if (turn !== "b" && turn !== "w") return t("preset.position.invalidTurnError");

    return null;
}

// サーバーには前後の空白を除き、フィールドの間を 1 つの空白にそろえて渡す。
// クライアントは空白 1 つ区切りの開始局面でないと、対局開始時の局面を自分で組み立てられない
function normalizeSfenSpacing(sfen: string): string {
    return sfen.trim().replace(/\s+/g, " ");
}

// ─── コンポーネント ────────────────────────────────────────────────────────────

interface PositionPresetSelectorProps {
    /** 現在選択されている startSfen 値 */
    value: string;
    /** 変更時コールバック（startSfen 文字列を渡す） */
    onChange: (sfen: string) => void;
    /** 書式は読めるが、この画面では使えない局面のわけ。入力の誤りより後ろに置く */
    problem?: string | null;
    /** SFEN 直接入力の欄の誤りが変わったときに呼ぶ。誤りのあいだ value は直前の正しい局面のまま残る */
    onInputErrorChange?: (error: string | null) => void;
    /** 選択肢は外側の fieldset の外に描かれるので、fieldset の disabled では止まらない */
    disabled?: boolean;
}

/**
 * 開始局面セレクター。
 * プリセット選択 + SFEN 直接入力に対応。
 * ローカル対局・オンライン対局ルーム作成ダイアログで共用する。
 */
export function PositionPresetSelector({
    value,
    onChange,
    problem = null,
    onInputErrorChange,
    disabled = false,
}: PositionPresetSelectorProps): ReactElement {
    const messageId = useId();
    // プリセットの中に一致するものがあるかチェック
    const isPreset = isPresetStartSfen(value);
    const selectValue = isPreset ? value : CUSTOM_VALUE;
    const [customSfen, setCustomSfen] = useState(isPreset ? "" : value);
    const [sfenError, setSfenError] = useState<string | null>(null);
    // 待機中の部屋では、相手が設定した別の局面が value に届く。ただし自分が前に送った局面の
    // 返信も遅れて届くので、打っている間は置き換えず、入力欄を離れたときに今の value へ合わせる。
    // 離れたときの value が、入力欄を最後にそろえた (通知した・合わせた) ものなら、打ちかけの
    // 不正な文字列を残す
    const [editing, setEditing] = useState(false);
    const [listOpen, setListOpen] = useState(false);
    const [prevValue, setPrevValue] = useState(value);
    const [syncedValue, setSyncedValue] = useState(value);

    function notify(next: string): void {
        setSyncedValue(next);
        onChange(next);
    }

    // 自分の入力を通知した結果 (空白をそろえたもの) と、入力途中を表す "" では打った文字列を残す
    function syncCustomSfen(next: string): void {
        setSyncedValue(next);
        if (isPreset || next === "" || next === normalizeSfenSpacing(customSfen)) return;
        setCustomSfen(next);
        setSfenError(null);
    }

    if (value !== prevValue) {
        setPrevValue(value);
        // プリセットに切り替わると入力欄は blur を出さずに消えるので、編集中の印もここで外す
        if (isPreset) setEditing(false);
        else if (!editing) syncCustomSfen(value);
    }
    if (disabled) {
        if (listOpen) setListOpen(false);
        // 無効になった入力欄は blur を出さないので、離れたときと同じく value へ合わせる
        if (editing) {
            setEditing(false);
            if (value !== syncedValue) syncCustomSfen(value);
        }
    }
    const selectedPreset = POSITION_PRESETS.find((p) => p.value === selectValue);
    const inputError = selectValue === CUSTOM_VALUE ? sfenError : null;
    const shownError = inputError ?? problem;

    useEffect(() => {
        onInputErrorChange?.(inputError);
    }, [inputError, onInputErrorChange]);

    function handleSelectChange(selected: string): void {
        // 戻ったときに入力欄に残っている不正な文字列は通知しないので、その理由を出し直す
        setSfenError(
            selected === CUSTOM_VALUE && customSfen !== "" ? validateCustomSfen(customSfen) : null,
        );
        if (selected === CUSTOM_VALUE) {
            // カスタム入力モードへ切り替え（現在のカスタム SFEN を維持）
            // 入力欄が空や入力途中のままなら、局面としては通知しない
            notify(validateCustomSfen(customSfen) ? "" : normalizeSfenSpacing(customSfen));
        } else {
            notify(selected);
        }
    }

    function handleCustomInput(input: string): void {
        setCustomSfen(input);
        const error = validateCustomSfen(input);
        setSfenError(error);
        if (!error) {
            notify(normalizeSfenSpacing(input));
        }
    }

    return (
        <div className="flex flex-col gap-2">
            <Select
                value={selectValue}
                onValueChange={handleSelectChange}
                open={listOpen}
                onOpenChange={setListOpen}
                disabled={disabled}
            >
                <SelectTrigger aria-label={t("preset.position.selectLabel")}>
                    <SelectValue placeholder={t("preset.position.selectPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                    {POSITION_PRESETS.map((preset) => (
                        <SelectItem
                            key={preset.value}
                            value={preset.value}
                            className="min-h-10 text-sm"
                        >
                            {t(preset.label)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {selectValue === CUSTOM_VALUE && (
                <Input
                    aria-label={t("preset.position.sfenInputLabel")}
                    disabled={disabled}
                    aria-describedby={messageId}
                    placeholder={t("preset.position.sfenPlaceholder")}
                    value={customSfen}
                    onChange={(e) => handleCustomInput(e.target.value)}
                    onFocus={() => setEditing(true)}
                    onBlur={() => {
                        setEditing(false);
                        if (value !== syncedValue) syncCustomSfen(value);
                    }}
                    className={`font-mono text-xs ${shownError ? "border-destructive" : ""}`}
                    aria-invalid={shownError !== null}
                />
            )}
            {/* 説明と誤りを同じ枠で入れ替え、打っている間に下の欄を動かさない。狭い画面で 3 行になる説明の高さを取っておく */}
            {(shownError || selectedPreset?.description) && (
                <p
                    id={messageId}
                    aria-live="polite"
                    // 誤りに添える SFEN の例は空白の無い長い文字列なので、狭い幅では途中で折り返す
                    className={`text-xs wrap-anywhere ${selectValue === CUSTOM_VALUE ? "min-h-12" : ""} ${
                        shownError ? "text-destructive" : "text-wafuu-sumi-light"
                    }`}
                >
                    {shownError ?? (selectedPreset?.description && t(selectedPreset.description))}
                </p>
            )}
        </div>
    );
}
