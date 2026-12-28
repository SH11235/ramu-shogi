import { textWidth } from "@shogi/ui/components/book/textWidth";
import { RANKED_COLUMN, VALUED_COLUMN } from "../layout";

/** 列の右の線、行の左右の余白、手の名前の右の間。 */
const AROUND = 11;
/** 順位の数字と、その右の間。 */
const RANK = { near: 22, apart: 24 };
/** この幅からは、順位の数字と手の名前の頭の数字を、もっと離す。 */
const ROOMY = 128;
/** 等幅の数字の 1 字の幅。 */
const DIGIT = 7.2;
/** 値の無いことを表す線の幅。 */
const NO_VALUE = 12;

interface RowTexts {
    /** 列の幅。 */
    width: number;
    name: string;
    /** 符号を付けた評価値。定跡の手で値が無ければ null、値を書く所の無い手は空。 */
    value: string | null;
    tag?: string;
}

interface RowPlace {
    rank: "near" | "apart" | null;
    /** 手の名前を小さい字にする。 */
    small: boolean;
    /** 手の名前だけで 2 段にする。 */
    wraps: boolean;
    /** 手の名前の右か、下の段か。 */
    value: "beside" | "below" | null;
    /** 手の名前の下で値の左か、その下の段の全体か。 */
    tag: "name" | "row" | null;
}

/** いままでの手の行に、何をどこに置くか。行の高さに入るのは 2 段まで。 */
export function placeRow({ width, name, value, tag }: RowTexts): RowPlace {
    const rank = width < RANKED_COLUMN ? null : width < ROOMY ? "near" : "apart";
    const alone = width - AROUND - (rank ? RANK[rank] : 0);
    const digits = value === null ? NO_VALUE : value.length * DIGIT;
    const beside = width < VALUED_COLUMN ? alone : alone - digits;
    const wraps = textWidth(name, 12) > alone;
    const isBeside = textWidth(name, 12) <= beside;
    return {
        rank,
        small: textWidth(name, 14) > (isBeside ? beside : alone),
        wraps,
        value:
            width < VALUED_COLUMN || value === "" || wraps ? null : isBeside ? "beside" : "below",
        tag:
            tag === undefined || !isBeside
                ? null
                : rank === "apart" && textWidth(tag, 12) <= beside
                  ? "name"
                  : "row",
    };
}
