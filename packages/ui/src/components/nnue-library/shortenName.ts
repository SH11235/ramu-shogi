/** 末尾だけが違う名前も見分けられるよう、`head` + `tail` 文字より長い名前は中ほどを省く。 */
export function shortenName(name: string, head: number, tail: number): string {
    const chars = [...name];
    if (chars.length <= head + tail + 1) return name;
    return `${chars.slice(0, head).join("")}…${chars.slice(-tail).join("")}`;
}
