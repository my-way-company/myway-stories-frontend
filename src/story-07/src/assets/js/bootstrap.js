import { createAsyncScope, DEFAULT_TIMEOUT_MS } from "./async.js";

import { createDiagnostics, reportSafely } from "./diagnostics.js";

const diagnostics = createDiagnostics();

export function readDiagnostics() {
    return diagnostics.read();
}

function reportGlobalErrors(windowRef) {
    windowRef.addEventListener("error", (event => {
        reportSafely(diagnostics.report, {
            operation: "runtime",
            stage: "script",
            status: null,
            code: "uncaught_error"
        }, event.error);
    }));
    windowRef.addEventListener("unhandledrejection", (event => {
        reportSafely(diagnostics.report, {
            operation: "runtime",
            stage: "promise",
            status: null,
            code: "unhandled_rejection"
        }, event.reason);
    }));
}

function showApp(documentRef) {
    documentRef.querySelector(".app-shell")?.removeAttribute("hidden");
    documentRef.getElementById("app-bootstrap-error")?.setAttribute("hidden", "");
}

function showAppStartFailure(documentRef) {
    documentRef.querySelector(".app-shell")?.setAttribute("hidden", "");
    const fallback = documentRef.getElementById("app-bootstrap-error");
    fallback?.removeAttribute("hidden");
    fallback?.setAttribute("role", "alert");
    const message = fallback?.querySelector("[data-bootstrap-message]");
    if (message) message.textContent = "The application could not be started. Reload and try again.";
}

async function bootstrap({windowRef, documentRef}) {
    let scope;
    try {
        scope = createAsyncScope({
            timeoutMs: DEFAULT_TIMEOUT_MS
        });
        const loadAppModule = () => import("./app.js");
        const appModule = await scope.run(loadAppModule);
        const startApp = appModule.startApp;
        scope.cleanup();
        const result = await startApp({
            diagnostics,
            windowRef,
            documentRef
        });
        if (result?.kind !== "ready") showAppStartFailure(documentRef); else showApp(documentRef);
    } catch (error) {
        reportSafely(diagnostics.report, {
            operation: "bootstrap",
            stage: "module",
            status: null,
            code: scope?.isTimeout() ? "timeout" : "bootstrap_failed"
        }, error);
        showAppStartFailure(documentRef);
    } finally {
        scope?.cleanup();
    }
}

reportGlobalErrors(window);

void bootstrap({
    windowRef: window,
    documentRef: document
});
