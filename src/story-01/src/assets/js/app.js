import { createAsyncScope, DEFAULT_TIMEOUT_MS } from "./async.js";

import { createDiagnostics, reportSafely } from "./diagnostics.js";

import Alpine from "./vendor/alpinejs@3.x.x/dist/module.esm.min.js";

import { createApp } from "./base.js";

import { createToastStore } from "./toast.js";

import { routes, notFoundRoute, DEFAULT_PAGE, API_PREFIX, STORY } from "./routes.js";

async function createApiRequest({apiPrefix, windowRef, documentRef, diagnostics, reportError, fetchImpl}) {
    const scope = createAsyncScope({
        timeoutMs: DEFAULT_TIMEOUT_MS
    });
    try {
        const {createApiUrlPolicy, createPageRequestId, createRequester} = await scope.run((() => import("./requester.js")));
        const apiBase = new URL(apiPrefix, documentRef.baseURI);
        const pageRequestId = createPageRequestId({
            performanceApi: windowRef.performance,
            cryptoApi: windowRef.crypto
        });
        diagnostics.setPageRequestId(pageRequestId);
        return createRequester({
            reportError,
            fetchImpl,
            pageRequestId,
            validateUrl: createApiUrlPolicy({
                baseUrl: documentRef.baseURI,
                apiPrefix: apiBase.pathname
            }),
            resolveUrl: path => new URL(path, apiBase).href
        });
    } finally {
        scope.cleanup();
    }
}

export async function startApp({diagnostics = createDiagnostics(), windowRef, documentRef} = {}) {
    const reportError = diagnostics.report;
    let startupScope;
    let shell;
    let started = false;
    let resolveReady;
    const ready = new Promise((resolve => {
        resolveReady = resolve;
    }));
    try {
        const fetchImpl = windowRef.fetch.bind(windowRef);
        documentRef.title = STORY.documentTitle;
        const request = API_PREFIX === null ? null : await createApiRequest({
            apiPrefix: API_PREFIX,
            windowRef,
            documentRef,
            diagnostics,
            reportError,
            fetchImpl
        });
        function onInitialized(result) {
            resolveReady?.(result);
            resolveReady = null;
        }
        function createShell() {
            const pageDependencies = {
                tasks: {
                    notify: (message, options) => Alpine.store("toast").show(message, options),
                    request,
                    reportError,
                    confirmDelete: message => windowRef.confirm(message)
                }
            };
            const shellOptions = {
                Alpine,
                routes,
                notFoundRoute,
                defaultPage: DEFAULT_PAGE,
                story: STORY,
                fetchImpl,
                documentRef,
                windowRef,
                pageDependencies,
                reportError,
                readDiagnostics: diagnostics.read,
                onInitialized
            };
            shell = createApp(shellOptions);
            const destroyShell = shell.destroy;
            shell.destroy = function() {
                try {
                    destroyShell.call(this);
                } finally {
                    Alpine.store("toast").clear();
                }
            };
            return shell;
        }
        Alpine.store("toast", createToastStore());
        Alpine.data("app", createShell);
        Alpine.start();
        startupScope = createAsyncScope({
            timeoutMs: DEFAULT_TIMEOUT_MS
        });
        const result = await startupScope.run((() => ready));
        if (result?.kind !== "ready") return result ?? {
            kind: "error"
        };
        started = true;
        return {
            kind: "ready"
        };
    } catch (error) {
        reportSafely(reportError, {
            operation: "bootstrap",
            stage: "init",
            status: null,
            code: startupScope?.isTimeout() ? "timeout" : "bootstrap_failed"
        }, error);
        return {
            kind: "error"
        };
    } finally {
        resolveReady = null;
        startupScope?.cleanup();
        if (!started) {
            try {
                shell?.destroy();
            } catch (error) {
                reportSafely(reportError, {
                    operation: "bootstrap",
                    stage: "cleanup",
                    status: null,
                    code: "cleanup_failed"
                }, error);
            }
        }
    }
}
