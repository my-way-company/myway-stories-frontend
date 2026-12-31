import { createAsyncScope } from "./async.js";

import { reportSafely } from "./diagnostics.js";

import { cancelResponseBody, readUnauthorizedHeader } from "./http.js";

export const PAGE_RESULT = Object.freeze({
    READY: "ready",
    NOT_FOUND: "not_found",
    STALE: "stale",
    DESTROYED: "destroyed",
    ERROR: "error"
});

const emptyPageFactory = () => ({});

export function parseRoute(hash, defaultPage) {
    if (typeof hash !== "string") return defaultPage;
    return hash.replace(/^#\//, "").split("?")[0] || defaultPage;
}

export function findRoute(routes, pageName) {
    return Object.hasOwn(routes, pageName) ? routes[pageName] : null;
}

export function createPageRouter({Alpine, routes, fetchImpl, documentRef, pageDependencies = {}, reportError = () => {}, importImpl = url => import(url), createScope = createAsyncScope, onUnauthorized}) {
    let navigationId = 0;
    let activeScope = null;
    let destroyed = false;
    const isActive = id => !destroyed && id === navigationId;
    function pageError({stage, status = null, code, cause}) {
        const result = {
            kind: PAGE_RESULT.ERROR,
            operation: "page_load",
            stage,
            status,
            code
        };
        reportSafely(reportError, result, cause ?? result);
        return result;
    }
    const reportCleanup = cause => pageError({
        stage: "cleanup",
        code: "cleanup_failed",
        cause
    });
    function clearPageRoot(pageRoot) {
        for (const child of [ ...pageRoot.children ]) {
            try {
                Alpine.destroyTree(child);
            } catch (error) {
                reportCleanup(error);
            }
        }
        Alpine.mutateDom((() => pageRoot.replaceChildren()));
    }
    function wrapPageLifecycle(page, scope) {
        const {init, destroy} = page;
        let initResult;
        page.init = function() {
            initResult ??= scope.run((() => init?.call(this)));
            return initResult.catch((() => {}));
        };
        page.destroy = function() {
            try {
                void Promise.resolve(destroy?.call(this)).catch(reportCleanup);
            } catch (error) {
                reportCleanup(error);
            }
        };
        return () => initResult;
    }
    const router = {
        async mountPage(pageName) {
            if (destroyed) return {
                kind: PAGE_RESULT.DESTROYED
            };
            const id = ++navigationId;
            activeScope?.abort();
            let scope;
            let stage = "root";
            let status = null;
            let pageRoot;
            try {
                scope = createScope();
                activeScope = scope;
                pageRoot = documentRef.getElementById("page-root");
                if (!pageRoot) throw new Error("Page root is unavailable");
                clearPageRoot(pageRoot);
                const route = findRoute(routes, pageName);
                if (!route) return {
                    kind: PAGE_RESULT.NOT_FOUND
                };
                stage = "fragment";
                const fragmentUrl = new URL(route.fragment, documentRef.baseURI).href;
                const fetchFragment = () => fetchImpl(fragmentUrl, {
                    signal: scope.signal,
                    redirect: "error"
                });
                const response = await scope.run(fetchFragment, cancelResponseBody);
                if (!isActive(id)) {
                    cancelResponseBody(response);
                    return {
                        kind: PAGE_RESULT.STALE
                    };
                }
                status = response.status;
                if (status === 401 && onUnauthorized) {
                    cancelResponseBody(response);
                    stage = "session";
                    try {
                        await scope.run((() => onUnauthorized(readUnauthorizedHeader(response))));
                    } catch (error) {
                        if (!isActive(id)) return {
                            kind: PAGE_RESULT.STALE
                        };
                        return pageError({
                            stage,
                            status,
                            code: "session_handler_failed",
                            cause: error
                        });
                    }
                    if (!isActive(id)) return {
                        kind: PAGE_RESULT.STALE
                    };
                    return pageError({
                        stage,
                        status,
                        code: "unauthorized"
                    });
                }
                if (!response.ok) {
                    cancelResponseBody(response);
                    return pageError({
                        stage,
                        status,
                        code: "http"
                    });
                }
                stage = "body";
                const html = await scope.run((() => response.text()));
                if (!isActive(id)) return {
                    kind: PAGE_RESULT.STALE
                };
                stage = "module";
                const pageModule = await scope.run((() => importImpl(new URL(route.module, documentRef.baseURI).href)));
                if (!isActive(id)) return {
                    kind: PAGE_RESULT.STALE
                };
                stage = "factory";
                const {component, create} = pageModule.page;
                const page = create(pageDependencies[pageName] ?? {});
                const getInitResult = wrapPageLifecycle(page, scope);
                Alpine.data(component, (() => page));
                stage = "mount";
                try {
                    Alpine.mutateDom((() => {
                        pageRoot.innerHTML = html;
                    }));
                    for (const child of [ ...pageRoot.children ]) Alpine.initTree(child);
                } finally {
                    Alpine.data(component, emptyPageFactory);
                }
                const initResult = getInitResult();
                if (!initResult) throw new Error("The page component did not initialize.");
                stage = "init";
                await initResult;
                if (!isActive(id)) return {
                    kind: PAGE_RESULT.STALE
                };
                return {
                    kind: PAGE_RESULT.READY
                };
            } catch (error) {
                if (!isActive(id)) return {
                    kind: PAGE_RESULT.STALE
                };
                const code = scope?.isTimeout() ? "timeout" : error?.name === "AbortError" ? "abort" : `${stage}_failed`;
                const result = pageError({
                    stage,
                    status,
                    code,
                    cause: error
                });
                try {
                    if (pageRoot) clearPageRoot(pageRoot);
                } catch (cleanupError) {
                    reportCleanup(cleanupError);
                }
                return result;
            } finally {
                scope?.cleanup();
                if (isActive(id)) activeScope = null;
            }
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            navigationId++;
            activeScope?.abort();
            activeScope = null;
            const pageRoot = documentRef.getElementById("page-root");
            if (pageRoot) clearPageRoot(pageRoot);
        }
    };
    return router;
}
