/**
 * happy-dom は、カンマで並べたメディアクエリを「どれか」でなく「全部」が当てはまるときだけ当てはまると
 * みなす。ブラウザと同じく「どれか」で判定する。
 */
if (typeof window !== "undefined") {
    const prototype = Object.getPrototypeOf(window.matchMedia("all")) as MediaQueryList;
    const native = Object.getOwnPropertyDescriptor(prototype, "matches")?.get;
    if (!native) throw new Error("MediaQueryList.matches が見つかりません");
    const { matchMedia } = window;
    Object.defineProperty(prototype, "matches", {
        configurable: true,
        get(this: MediaQueryList): boolean {
            const queries = this.media.split(",");
            if (queries.length === 1) return native.call(this) as boolean;
            return queries.some((query) => native.call(matchMedia.call(window, query)));
        },
    });
}
