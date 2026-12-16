import { type SimpleMessageId, t } from "@shogi/i18n";
import { argLabel } from "./toolCatalog";
import type { JobPhase, ToolArg, ValidationIssue } from "./types";

/** 文に並べる引数の名前の数。これを超える分は「ほか N 項目」にまとめる。 */
const NAMES_SHOWN = 3;
/** 欄の直下に出すのは、関係する引数がこの数までのエラー。それより多いものは確認の欄にだけ出す。 */
const FIELD_ARGS_MAX = 2;

export interface IssueView {
    /** 同じ文が 2 回届いても一覧の鍵が重ならないための通し番号つきの鍵。 */
    key: string;
    /** 画面の言語で作った文。作れない種類のときは、ツールの文をそのまま出す。 */
    text: string;
    /** ツールが出した元の文 (補足)。`text` がそれ自身のときは null。 */
    detail: string | null;
    /** 画面に並んでいる、関係する引数。先頭の欄へ移れる。 */
    argIds: string[];
}

function quoted(names: readonly string[]): string {
    const shown = names
        .slice(0, NAMES_SHOWN)
        .map((name) => t("desktop.toolsIssue.quotedName", { name }));
    const joined = shown.join(t("desktop.toolsFormat.listSeparator"));
    return names.length > NAMES_SHOWN
        ? t("desktop.toolsIssue.namesMoreValue", {
              names: joined,
              count: names.length - NAMES_SHOWN,
          })
        : joined;
}

function builtText(issue: ValidationIssue, targets: readonly ToolArg[], toolName: string) {
    if (targets.length === 0) return null;
    const names = targets.map((arg) => argLabel(toolName, arg));
    const one = targets.length === 1 ? { name: names[0] } : null;
    switch (issue.code) {
        case "missing":
            return one
                ? t("desktop.toolsIssue.missingMessage", one)
                : t("desktop.toolsIssue.missingAnyMessage", { names: quoted(names) });
        case "invalid_value": {
            if (!one) return t("desktop.toolsIssue.checkArgsMessage", { names: quoted(names) });
            const kind = targets[0].value.kind;
            if (kind === "int") return t("desktop.toolsIssue.invalidIntMessage", one);
            if (kind === "float") return t("desktop.toolsIssue.invalidNumberMessage", one);
            return t("desktop.toolsIssue.invalidValueMessage", one);
        }
        case "input_not_found":
            return t("desktop.toolsIssue.inputNotFoundMessage", { names: quoted(names) });
        case "conflict":
            return names.length === 2
                ? t("desktop.toolsIssue.conflictMessage", { first: names[0], second: names[1] })
                : t("desktop.toolsIssue.checkArgsMessage", { names: quoted(names) });
        case "output_conflict":
            return t("desktop.toolsIssue.outputConflictMessage", { names: quoted(names) });
        case "unavailable":
            return t("desktop.toolsIssue.unavailableMessage", { names: quoted(names) });
        case "parse":
            return t("desktop.toolsIssue.checkArgsMessage", { names: quoted(names) });
        default:
            return null;
    }
}

const WARNING_TEXTS: Record<string, SimpleMessageId> = {
    memory: "desktop.toolsIssue.memoryWarning",
};

export interface IssuesByArg {
    byArg: Map<string, IssueView[]>;
    /** 確認の欄に並べる全部 (欄に結び付くものも含む。そこから欄へ移れる)。 */
    all: IssueView[];
}

/**
 * 検証のエラーを画面の文にして、欄ごとに割り当てる。文は取り決めの `code` と引数のラベルから作り、
 * ツールの元の文は補足に回す (ツールの文は 1 つの言語でしか出ない)。
 */
export function groupIssues(
    issues: readonly ValidationIssue[],
    args: readonly ToolArg[],
    toolName: string,
): IssuesByArg {
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    const byArg = new Map<string, IssueView[]>();
    const all: IssueView[] = [];
    for (const [index, issue] of issues.entries()) {
        const targets = issue.args.flatMap((id) => byId.get(id) ?? []);
        const built = builtText(issue, targets, toolName);
        const view: IssueView = {
            key: `${index}:${issue.code}:${issue.args.join(",")}`,
            text: built ?? issue.message,
            detail: built === null ? null : issue.message,
            argIds: targets.map((arg) => arg.id),
        };
        all.push(view);
        if (targets.length > FIELD_ARGS_MAX) continue;
        for (const arg of targets) byArg.set(arg.id, [...(byArg.get(arg.id) ?? []), view]);
    }
    return { byArg, all };
}

/** 注意は種類が決まっていないので、知っている `code` だけ画面の文にし、ほかはツールの文をそのまま出す。 */
export function warningViews(warnings: readonly ValidationIssue[]): IssueView[] {
    return warnings.map((warning, index) => {
        const id = WARNING_TEXTS[warning.code];
        return {
            key: `${index}:${warning.code}`,
            text: id ? t(id) : warning.message,
            detail: id ? warning.message : null,
            argIds: warning.args,
        };
    });
}

const DEFERRED_TEXTS: Record<string, SimpleMessageId> = {
    engine_startup: "desktop.toolsIssue.engineStartupDeferred",
    nnue_format: "desktop.toolsIssue.nnueFormatDeferred",
    output_lock: "desktop.toolsIssue.outputLockDeferred",
    chunk_memory: "desktop.toolsIssue.chunkMemoryDeferred",
};

export function deferredText(check: { code: string; message: string }): string {
    const id = DEFERRED_TEXTS[check.code];
    return id ? t(id) : check.message;
}

const PHASE_LABELS: Record<string, SimpleMessageId> = {
    play: "desktop.toolsJob.playPhaseLabel",
    write: "desktop.toolsJob.writePhaseLabel",
};

/** 段の名前。`id` を知っていれば画面の文言、知らなければツールの `label` をそのまま出す。 */
export function phaseLabel(phase: Pick<JobPhase, "id" | "label">): string {
    const id = PHASE_LABELS[phase.id];
    return id ? t(id) : phase.label;
}
