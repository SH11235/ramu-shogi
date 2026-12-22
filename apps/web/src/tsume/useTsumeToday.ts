import { useEffect, useState } from "react";
import { tsumeDayOf } from "./dailyTsume";

/** 今日の問題の番号。開いたままの画面では、次に表へ戻したときに日付を見直す (解いている途中では変えない) */
export function useTsumeToday(): number {
    const [today, setToday] = useState(() => tsumeDayOf(new Date()));
    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState === "visible") setToday(tsumeDayOf(new Date()));
        };
        document.addEventListener("visibilitychange", refresh);
        return () => document.removeEventListener("visibilitychange", refresh);
    }, []);
    return today;
}
