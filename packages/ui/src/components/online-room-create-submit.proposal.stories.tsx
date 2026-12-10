import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactElement } from "react";

// ルーム作成の下端 (ロボット確認・ボタン・押せない理由) の見た目の案。owner の了承の後に
// CreateRoomPage へ実装し、この story は実装した部品の story に置き換える。

type Phase =
    | "idle"
    | "checkboxNeeded"
    | "checkboxDone"
    | "checking"
    | "creating"
    | "reservedIdle"
    | "currentChecking";

const labelClass = "text-sm font-medium text-wafuu-sumi";
const hintClass = "text-xs text-wafuu-sumi-light";

function FormTail({ dimmed }: { dimmed: boolean }): ReactElement {
    const dim = dimmed ? "opacity-50" : "";
    return (
        <div className={`flex flex-col gap-6 ${dim}`}>
            <div className="flex flex-col gap-2">
                <label className={`${labelClass} flex min-h-8 items-center gap-1.5`}>
                    <input type="checkbox" className="h-4 w-4 accent-wafuu-shu" disabled={dimmed} />
                    待った
                </label>
                <p className={hintClass}>相手が認めると、直前の手を取り消せます</p>
            </div>
            <div className="flex flex-col gap-2">
                <label className={`${labelClass} flex min-h-8 items-center gap-1.5`}>
                    <input type="checkbox" className="h-4 w-4 accent-wafuu-shu" disabled={dimmed} />
                    AI サポート
                </label>
                <p className={hintClass}>
                    対局中に、AI
                    へ候補手と評価値を聞けます。聞ける回数は先手・後手で別に決められます
                </p>
            </div>
        </div>
    );
}

// Cloudflare のチェックボックスの代わり。大きさ (300×65、狭い幅では幅に合わせて縮む) だけを本物に合わせる
function WidgetStandIn({ done }: { done: boolean }): ReactElement {
    return (
        <div className="flex h-[65px] w-[300px] max-w-full items-center justify-between gap-2 rounded-sm border border-border bg-muted px-3">
            <span className="flex items-center gap-2.5 whitespace-nowrap text-xs text-wafuu-sumi">
                {done ? (
                    <span className="flex h-6 w-6 items-center justify-center text-status-success">
                        ✓
                    </span>
                ) : (
                    <span className="h-6 w-6 rounded-sm border-2 border-wafuu-sumi-light bg-background" />
                )}
                {done ? "成功しました" : "私はロボットではありません"}
            </span>
            <span className="text-right text-xs font-bold text-wafuu-sumi-light">CLOUDFLARE</span>
        </div>
    );
}

function ButtonSpinner(): ReactElement {
    return (
        <span
            aria-hidden="true"
            className="inline-block h-4 w-4 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin"
        />
    );
}

function SubmitArea({ phase }: { phase: Phase }): ReactElement {
    const showWidget = phase === "checkboxNeeded" || phase === "checkboxDone";
    const reserved = phase === "reservedIdle";
    const disabled =
        phase === "checkboxNeeded" ||
        phase === "checking" ||
        phase === "creating" ||
        phase === "currentChecking";
    const busy = phase === "checking" || phase === "creating";
    const label =
        phase === "checking"
            ? "確認しています"
            : phase === "creating"
              ? "作成中..."
              : phase === "currentChecking"
                ? "下の確認を済ませてください"
                : "ルームを作る";
    const reason = phase === "checkboxNeeded" ? "上の確認を済ませてください" : null;
    // 今の画面は待つ間も押せないボタンを薄くする。案では待つ間は薄くせず、印と文で待ちを示す
    const buttonDim = phase === "checkboxNeeded" || phase === "currentChecking";

    return (
        <div className="flex flex-col gap-2">
            {showWidget ? <WidgetStandIn done={phase === "checkboxDone"} /> : null}
            {reserved ? <div className="h-[65px]" /> : null}
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                <button
                    type="button"
                    disabled={disabled}
                    aria-busy={busy}
                    className={`flex shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground shadow-sm ${buttonDim ? "opacity-50" : ""}`}
                >
                    {busy ? <ButtonSpinner /> : null}
                    {label}
                </button>
                <p className={`min-h-4 ${hintClass} ${reason ? "" : "invisible"}`}>{reason}</p>
            </div>
            {phase === "currentChecking" ? <WidgetStandIn done={false} /> : null}
        </div>
    );
}

function Page({ phase }: { phase: Phase }): ReactElement {
    return (
        <div className="mx-auto flex max-w-[480px] flex-col gap-6 px-4 py-6">
            <FormTail dimmed={phase === "currentChecking"} />
            <SubmitArea phase={phase} />
        </div>
    );
}

const meta = {
    title: "オンライン対局/ルーム作成の下端 (案)",
    component: Page,
} satisfies Meta<typeof Page>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 今: 押すと下にチェックボックスが出て、ボタンもフォームも薄くなる。 */
export const 今_押した後に確認が出る: Story = { args: { phase: "currentChecking" } };

/** 案 1: 確認はページを開いた時点で裏で済ませる。大半の人には何も出ない。 */
export const 案1_確認が要らないとき: Story = { args: { phase: "idle" } };

/** 案 1: 確認が要る人には、押す前にボタンの直上へチェックボックスが出る。 */
export const 案1_確認が要るとき: Story = { args: { phase: "checkboxNeeded" } };

/** 案 1: チェックを済ませるとボタンが押せる。枠は残し、並びを動かさない。 */
export const 案1_確認を済ませた後: Story = { args: { phase: "checkboxDone" } };

/** 押した直後に確認が終わっていないとき。ボタンの中で回る印と文を出し、フォームは薄くしない。 */
export const 案1_押して確認を待つ間: Story = { args: { phase: "checking" } };

/** 押した後、部屋を作る応答を待つ間。 */
export const 案1_作成中: Story = { args: { phase: "creating" } };

/** 案 2: 確認は今と同じく押した時に始め、ボタンの直上に枠の高さを最初から空けておく。 */
export const 案2_枠の場所を空けておく: Story = { args: { phase: "reservedIdle" } };
