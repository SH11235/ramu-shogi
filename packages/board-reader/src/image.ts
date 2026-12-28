import type { BoardCorners, BoardReadResult, Pixels } from "./types";

export interface Raster extends Pixels {
    originalWidth: number;
    originalHeight: number;
}
export type Failure = Extract<BoardReadResult, { ok: false }>;
/** 読み取りに使うファイルの中身。`model` のほかは、無くても読み取れる。 */
export interface Assets {
    model: ArrayBuffer;
    ryoko: ArrayBuffer;
    wood: ArrayBuffer;
    kernel: ArrayBuffer;
}
export type Request = {
    reuse?: boolean;
    remote?: boolean;
    image: Blob | Raster;
    corners?: BoardCorners;
    /** この Worker にまだ渡していなかった分。 */
    assets?: Partial<Assets>;
};
export type Reply =
    | BoardReadResult
    | "canvas"
    /** 渡されたうち、壊れていて使えないファイル。読み取りの返事は、この後に別に届く。 */
    | { broken: (keyof Assets)[] };

export function scaleCorners(corners: BoardCorners, x: number, y: number): BoardCorners {
    const scale = ([a, b]: readonly [number, number]): [number, number] => [a * x, b * y];
    return [scale(corners[0]), scale(corners[1]), scale(corners[2]), scale(corners[3])];
}

export async function rasterize(
    blob: Blob,
    canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<Raster | Failure> {
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    } catch {
        return { ok: false, reason: "undecodable" };
    }
    try {
        const { width: originalWidth, height: originalHeight } = bitmap;
        if (!originalWidth || !originalHeight) return { ok: false, reason: "undecodable" };
        // 検出用の濃淡画像と canvas の読み出し領域も同時に必要になる。
        const scale = Math.min(
            1,
            4096 / Math.max(originalWidth, originalHeight),
            Math.sqrt(12000000 / (originalWidth * originalHeight)),
        );
        const width = Math.max(1, Math.round(originalWidth * scale)),
            height = Math.max(1, Math.round(originalHeight * scale));
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return { ok: false, reason: "tooLarge" };
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, 0, 0, width, height);
        const { data } = ctx.getImageData(0, 0, width, height);
        return { width, height, originalWidth, originalHeight, data };
    } catch {
        return { ok: false, reason: "tooLarge" };
    } finally {
        bitmap.close();
        canvas.width = canvas.height = 0;
    }
}
