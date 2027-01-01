import { useEffect, useRef, useState } from "react";

export function useClipboardCopy() {
    const [result, setResult] = useState<"idle" | "copied" | "failed">("idle");
    const attempt = useRef(0);
    useEffect(() => {
        if (result !== "copied") return;
        const timer = setTimeout(() => setResult("idle"), 2_000);
        return () => clearTimeout(timer);
    }, [result]);

    const copy = async (text: string, onFailure?: () => void): Promise<boolean> => {
        const current = ++attempt.current;
        try {
            await navigator.clipboard.writeText(text);
            if (current !== attempt.current) return false;
            setResult("copied");
            return true;
        } catch {
            if (current !== attempt.current) return false;
            setResult("failed");
            onFailure?.();
            return false;
        }
    };
    const dismiss = () => setResult("idle");
    return { result, copy, dismiss };
}
