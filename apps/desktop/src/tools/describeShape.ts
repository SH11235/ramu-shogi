import type { ArgSpec, CommandSpec, ToolDescribe } from "./api";

type Raw = Record<string, unknown>;

function record(value: unknown): Raw {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Raw)
        : {};
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const flag = (value: unknown): boolean => value === true;
const count = (value: unknown): number | null =>
    typeof value === "number" && Number.isFinite(value) ? value : null;
const texts = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

/** 画面が知らない値として扱う印。`isSupportedArg` が通さないので、その引数は並ぶが指定できない。 */
const UNKNOWN = "unknown";

function normalizeArg(raw: unknown): ArgSpec | null {
    const arg = record(raw);
    const id = text(arg.id);
    if (id === null) return null;
    const value = record(arg.value);
    const ui = record(arg.ui);
    const range = arg.value === undefined || value.range == null ? null : record(value.range);
    // 使えるかどうかが書かれていない引数は、隠さずに並べて「指定できない」と出す。
    const availabilityKnown = typeof arg.available === "boolean";
    return {
        id,
        long: text(arg.long),
        short: text(arg.short),
        positional: flag(arg.positional),
        index: count(arg.index),
        help: text(arg.help),
        long_help: text(arg.long_help),
        value: {
            kind: text(value.kind) ?? UNKNOWN,
            min_values: count(value.min_values) ?? 1,
            max_values: count(value.max_values),
            repeatable: flag(value.repeatable),
            default_missing: text(value.default_missing),
            delimiter: text(value.delimiter),
            possible_values: (Array.isArray(value.possible_values) ? value.possible_values : [])
                .map(record)
                .flatMap((item) => {
                    const name = text(item.name);
                    return name === null ? [] : [{ name, help: text(item.help) }];
                }),
            range: range ? { min: count(range.min), max: count(range.max) } : null,
        },
        required: flag(arg.required),
        default: Array.isArray(arg.default) ? texts(arg.default) : null,
        conflicts_with: texts(arg.conflicts_with),
        requires: texts(arg.requires),
        required_unless: texts(arg.required_unless),
        hidden: flag(arg.hidden),
        available: availabilityKnown ? flag(arg.available) : true,
        unavailable_reason: text(arg.unavailable_reason),
        ui: {
            role: text(ui.role) ?? UNKNOWN,
            file_kinds: texts(ui.file_kinds),
            format_hint: text(ui.format_hint),
            unit: text(ui.unit),
            section: text(ui.section) ?? "advanced",
            dangers: Array.isArray(ui.dangers) ? texts(ui.dangers) : [UNKNOWN],
            gui: availabilityKnown ? (text(ui.gui) ?? UNKNOWN) : UNKNOWN,
        },
    };
}

function normalizeCommand(raw: unknown): CommandSpec {
    const command = record(raw);
    return {
        name: text(command.name) ?? "",
        about: text(command.about),
        long_about: text(command.long_about),
        args: (Array.isArray(command.args) ? command.args : []).flatMap(
            (arg) => normalizeArg(arg) ?? [],
        ),
        subcommands: (Array.isArray(command.subcommands) ? command.subcommands : []).map(
            normalizeCommand,
        ),
        subcommand_required: flag(command.subcommand_required),
    };
}

/**
 * ツールが出した引数定義を、画面が前提にする形にそろえる。Rust 側は欠けた鍵を許して元の JSON を
 * そのまま渡すので、欠けた所を「知らない値」で埋めて、その引数を指定できない扱いにする
 * (欠けを許す側の既定値で埋めると、禁止の印を落とした定義が素通りする)。
 */
export function normalizeDescribe(raw: unknown): ToolDescribe {
    const description = record(raw);
    const build = record(description.build);
    const capabilities = record(description.capabilities);
    const resume = record(capabilities.resume);
    return {
        schema: count(description.schema) ?? 0,
        tool: text(description.tool) ?? "",
        package_version: text(description.package_version) ?? "",
        build: { commit: text(build.commit), features: texts(build.features) },
        capabilities: {
            validate_only: flag(capabilities.validate_only),
            job_status_file: flag(capabilities.job_status_file),
            job_stop_file: flag(capabilities.job_stop_file),
            resume: { mode: text(resume.mode) ?? "none", args: texts(resume.args) },
        },
        command: normalizeCommand(description.command),
    };
}
