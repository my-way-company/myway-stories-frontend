import { createAsyncScope, DEFAULT_TIMEOUT_MS } from "./async.js";

import { createDiagnostics, reportSafely } from "./diagnostics.js";

import Alpine from "./vendor/alpinejs@3.x.x/dist/module.esm.min.js";

import { createApp } from "./base.js";

import { createToastStore } from "./toast.js";

import { routes, notFoundRoute, DEFAULT_PAGE, API_PREFIX, SESSION, STORY } from "./routes.js";

async function createSession({config, windowRef, documentRef, reportError, fetchImpl}) {
    const scope = createAsyncScope({
        timeoutMs: DEFAULT_TIMEOUT_MS
    });
    try {
        const {createSessionGuard, createSignOut, createReloadForSignIn, createUserDetail, csrfHeaders, notifySessionExpired, onSessionExpired} = await scope.run((() => import("./session.js")));
        const expire = (reason = "") => notifySessionExpired(reason, windowRef);
        return {
            guard: createSessionGuard({
                fetchImpl,
                checkUrl: new URL("index.html", documentRef.baseURI).href,
                eventTarget: windowRef,
                documentRef,
                onExpired: reason => expire(reason),
                reportError
            }),
            signOut: createSignOut({
                fetchImpl,
                getCookieString: () => documentRef.cookie,
                baseUrl: documentRef.baseURI,
                trustedHostGroups: config.signOutHostGroups,
                navigate: url => windowRef.location.assign(url),
                onUnauthorized: () => expire(),
                onSignedOut: () => expire()
            }),
            reloadForSignIn: createReloadForSignIn({
                getStorage: () => windowRef.sessionStorage,
                now: () => Date.now(),
                reload: () => windowRef.location.reload()
            }),
            loadUserDetail: createUserDetail({
                fetchImpl,
                baseUrl: documentRef.baseURI,
                reportError
            }),
            onExpired: handler => onSessionExpired(handler, windowRef),
            expire,
            headers: method => csrfHeaders(method, documentRef.cookie)
        };
    } finally {
        scope.cleanup();
    }
}

async function createApiRequest({apiPrefix, windowRef, documentRef, diagnostics, reportError, fetchImpl, session}) {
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
            resolveUrl: path => new URL(path, apiBase).href,
            getHeaders: session.headers,
            onUnauthorized: session.expire,
            canMutate: session.guard.canMutate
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
    let session = null;
    const ready = new Promise((resolve => {
        resolveReady = resolve;
    }));
    try {
        const fetchImpl = windowRef.fetch.bind(windowRef);
        documentRef.title = STORY.documentTitle;
        session = await createSession({
            config: SESSION,
            windowRef,
            documentRef,
            reportError,
            fetchImpl
        });
        const request = API_PREFIX === null ? null : await createApiRequest({
            apiPrefix: API_PREFIX,
            windowRef,
            documentRef,
            diagnostics,
            reportError,
            fetchImpl,
            session
        });
        function onInitialized(result) {
            resolveReady?.(result);
            resolveReady = null;
        }
        function createShell() {
            const pageDependencies = {
                tasks: {
                    notify: (message, options) => shell?.sessionExpired ? null : Alpine.store("toast").show(message, options),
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
                onInitialized,
                session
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
            try {
                session?.guard.destroy();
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
