/** 末尾だけが違う名前も見分けられるよう、`head` + `tail` 文字より長い名前は中ほどを省く。 */
export function shortenName(name: string, head: number, tail: number): string {
    const chars = [...name];
    if (chars.length <= head + tail + 1) return name;
    return `${chars.slice(0, head).join("")}…${chars.slice(-tail).join("")}`;
}

/** `fits` が通る範囲でいちばん長く残した名前。全部入ればそのまま返す。 */
export function shortenNameToFit(name: string, fits: (name: string) => boolean): string {
    if (fits(name)) return name;
    const shorten = (kept: number) => shortenName(name, Math.ceil(kept / 2), Math.floor(kept / 2));
    let shown = 2;
    let tooLong = [...name].length;
    while (tooLong - shown > 1) {
        const middle = Math.floor((shown + tooLong) / 2);
        if (fits(shorten(middle))) shown = middle;
        else tooLong = middle;
    }
    return shorten(shown);
}
