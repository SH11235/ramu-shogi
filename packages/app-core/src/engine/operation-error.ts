type EngineOperationCode =
    | "analysisBusy"
    | "mateBusy"
    | "searchBeforeNnue"
    | "nnueLoadCancelled"
    | "embeddedRoutingConflict"
    | "searchBeforeAnalysis"
    | "mateBeforeAnalysis"
    | "searchBeforeMate"
    | "mateUnavailable"
    | "mateCancelledBeforeStart"
    | "engineBytesUnavailable"
    | "engineErrorState";

export class EngineOperationError extends Error {
    constructor(
        readonly code: EngineOperationCode,
        diagnostic: string = code,
    ) {
        super(diagnostic);
        this.name = "EngineOperationError";
    }
}

export type EngineOperationNotice = "analysisStateLost" | "positionResetAfterRecovery";
