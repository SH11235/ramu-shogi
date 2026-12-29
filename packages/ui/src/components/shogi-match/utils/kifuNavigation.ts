export const KIFU_NAVIGATION_KEYS = new Set([
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Home",
    "End",
]);

/** ブラウザーの戻る・進む、範囲選択、ピンチズームなどは手送りに使わない。 */
export function isPlainKifuInput(event: KeyboardEvent | WheelEvent): boolean {
    return !(
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        ("isComposing" in event && event.isComposing)
    );
}
