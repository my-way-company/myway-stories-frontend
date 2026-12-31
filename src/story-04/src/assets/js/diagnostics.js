const reportedErrors = new WeakSet;

let reporting = false;

export function reportSafely(reporter, event, error) {
    if (typeof reporter !== "function" || reporting) return;
    const trackable = error !== null && (typeof error === "object" || typeof error === "function");
    if (trackable && reportedErrors.has(error)) return;
    if (trackable) reportedErrors.add(error);
    reporting = true;
    try {
        void Promise.resolve(reporter(event, error)).catch((() => {}));
    } catch {} finally {
        reporting = false;
    }
}

const identifier = value => typeof value === "string" && /^[a-z_]{1,64}$/.test(value) ? value : "unknown";

function describeError(error) {
    if (!(error instanceof Error)) return null;
    return {
        name: String(error.name),
        message: String(error.message),
        stack: String(error.stack ?? "")
    };
}

export function createDiagnostics({capacity = 50, pageRequestId = null} = {}) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) throw new TypeError("Invalid diagnostic capacity.");
    const records = [];
    let currentPageRequestId = pageRequestId;
    function report(event, error) {
        try {
            const id = event.pageRequestId ?? currentPageRequestId;
            const record = {
                operation: identifier(event.operation),
                stage: identifier(event.stage),
                code: identifier(event.code),
                status: Number.isInteger(event.status) && event.status >= 100 && event.status <= 599 ? event.status : null,
                pageRequestId: typeof id === "string" ? id : null,
                error: describeError(error)
            };
            records.push(record);
            if (records.length > capacity) records.shift();
        } catch {}
    }
    function setPageRequestId(value) {
        currentPageRequestId = typeof value === "string" && /^[0-9a-f]{32}$/.test(value) ? value : null;
    }
    function read() {
        return records.map((record => ({
            ...record,
            error: record.error && {
                ...record.error
            }
        })));
    }
    function clear() {
        records.length = 0;
    }
    return {
        report,
        setPageRequestId,
        read,
        clear
    };
}
