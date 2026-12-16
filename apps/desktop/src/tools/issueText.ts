import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ArgSpec, JobPhase, ValidationIssue } from "./api";
import { argLabel } from "./toolCatalog";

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

function builtText(issue: ValidationIssue, targets: readonly ArgSpec[], toolName: string) {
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

type WarningText = (names: string) => string;

/** 引数の名前を文に入れない注意。 */
const plain =
    (id: SimpleMessageId): WarningText =>
    () =>
        t(id);

/**
 * ツールが検証で出す注意の `code` ごとの、画面の文。ツールの文は 1 つの言語でしか出ないので、
 * 知っている `code` は画面の文だけを出す (量は実行前の確認の見積もりの行に出る)。
 * 同じ `code` を別の意味で使うツールがあるものは、関係する引数で見分ける。
 */
const WARNING_TEXTS: Record<string, (warning: ValidationIssue) => WarningText> = {
    memory: () => plain("desktop.toolsIssue.memoryWarning"),
    trailing_bytes: () => plain("desktop.toolsIssue.trailingBytesWarning"),
    empty_input: () => plain("desktop.toolsIssue.emptyInputWarning"),
    ignored_arg: () => (names) => t("desktop.toolsIssue.ignoredArgWarning", { names }),
    ignored_option: (warning) =>
        warning.args.includes("random_startpos")
            ? (names) => t("desktop.toolsIssue.ignoredArgWarning", { names })
            : plain("desktop.toolsIssue.enteringKingIgnoredWarning"),
    score_range: () => plain("desktop.toolsIssue.scoreRangeWarning"),
    default_time_control: () => plain("desktop.toolsIssue.defaultTimeControlWarning"),
    usi_model_not_explicit: () => plain("desktop.toolsIssue.usiModelNotExplicitWarning"),
    default_out_dir: () => plain("desktop.toolsIssue.defaultOutDirWarning"),
    outputs_truncated: () => plain("desktop.toolsIssue.outputsTruncatedWarning"),
    deletes_input: () => plain("desktop.toolsIssue.deletesInputWarning"),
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
    args: readonly ArgSpec[],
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

/**
 * 検証の注意を画面の文にする。知らない `code` は、ツールの文を「ツールからの知らせ」として補足に出す。
 */
export function warningViews(
    warnings: readonly ValidationIssue[],
    args: readonly ArgSpec[] = [],
    toolName = "",
): IssueView[] {
    const byId = new Map(args.map((arg) => [arg.id, arg]));
    return warnings.map((warning, index) => {
        const targets = warning.args.flatMap((id) => byId.get(id) ?? []);
        const known = WARNING_TEXTS[warning.code];
        const text = known ? known(warning) : null;
        const names =
            targets.length > 0
                ? quoted(targets.map((arg) => argLabel(toolName, arg)))
                : t("desktop.toolsIssue.someSettingsWord");
        return {
            key: `${index}:${warning.code}`,
            text: text ? text(names) : t("desktop.toolsIssue.toolNoticeLabel"),
            detail: text ? null : warning.message,
            argIds: targets.map((arg) => arg.id),
        };
    });
}

const DEFERRED_TEXTS: Record<string, SimpleMessageId> = {
    engine_startup: "desktop.toolsIssue.engineStartupDeferred",
    nnue_format: "desktop.toolsIssue.nnueFormatDeferred",
    output_lock: "desktop.toolsIssue.outputLockDeferred",
    chunk_memory: "desktop.toolsIssue.chunkMemoryDeferred",
    nps_floor: "desktop.toolsIssue.npsFloorDeferred",
    log_content: "desktop.toolsIssue.logContentDeferred",
    psv_content: "desktop.toolsIssue.psvContentDeferred",
    progress_coeff: "desktop.toolsIssue.progressCoeffDeferred",
    pending_finalization: "desktop.toolsIssue.pendingFinalizationDeferred",
    resume_fingerprint: "desktop.toolsIssue.resumeFingerprintDeferred",
    onnx_runtime: "desktop.toolsIssue.onnxRuntimeDeferred",
    resume_marker: "desktop.toolsIssue.resumeMarkerDeferred",
};

export function deferredText(check: { code: string; message: string }): string {
    const id = DEFERRED_TEXTS[check.code];
    return id ? t(id) : check.message;
}

const PHASE_LABELS: Record<string, SimpleMessageId> = {
    nps_bench: "desktop.toolsPhase.npsBenchLabel",
    preflight: "desktop.toolsPhase.enginePreflightLabel",
    play: "desktop.toolsJob.playPhaseLabel",
    parse: "desktop.toolsPhase.parseLabel",
    sprt: "desktop.toolsPhase.sprtLabel",
    generate: "desktop.toolsPhase.generateLabel",
    rescore: "desktop.toolsPhase.rescoreLabel",
    read: "desktop.toolsPhase.readLabel",
    shuffle: "desktop.toolsPhase.shuffleLabel",
    write: "desktop.toolsJob.writePhaseLabel",
    distribute: "desktop.toolsPhase.distributeLabel",
    split: "desktop.toolsPhase.splitLabel",
    merge: "desktop.toolsPhase.mergeLabel",
    validate: "desktop.toolsPhase.validateLabel",
    profile: "desktop.toolsPhase.profileLabel",
    filter: "desktop.toolsPhase.filterLabel",
    dedup: "desktop.toolsPhase.dedupLabel",
    load_nnue: "desktop.toolsPhase.loadNnueLabel",
    process: "desktop.toolsPhase.processLabel",
};

/** 段の名前。`id` を知っていれば画面の文言、知らなければツールの `label` をそのまま出す。 */
export function phaseLabel(phase: Pick<JobPhase, "id" | "label">): string {
    const id = PHASE_LABELS[phase.id];
    return id ? t(id) : phase.label;
}
