import { reportSafely } from "./diagnostics.js";

import { createPageRouter, findRoute, parseRoute, PAGE_RESULT } from "./router.js";

function buildNavigationSections(routes) {
    const navigationItems = Object.entries(routes).map((([name, route], index) => ({
        name,
        section: route.navSection ?? "",
        label: route.navLabel ?? name,
        icon: String(index + 1).padStart(2, "0")
    })));
    const navigationSections = [];
    for (const item of navigationItems) {
        let section = navigationSections.find((entry => entry.label === item.section));
        if (!section) {
            section = {
                label: item.section,
                items: []
            };
            navigationSections.push(section);
        }
        section.items.push(item);
    }
    return navigationSections;
}

export function createApp({Alpine, routes, notFoundRoute, story, defaultPage, fetchImpl, documentRef, windowRef, pageDependencies = {}, reportError = () => {}, readDiagnostics = () => [], session = null, onInitialized = () => {}}) {
    const router = createPageRouter({
        Alpine,
        routes,
        fetchImpl,
        documentRef,
        pageDependencies,
        reportError,
        onUnauthorized: session?.expire
    });
    let initialized = false;
    let destroyed = false;
    let hashChangeHandler = null;
    let desktopMedia = null;
    let desktopMediaHandler = null;
    let removeSessionExpiredListener = null;
    const navigationSections = buildNavigationSections(routes);
    function shellError(cause) {
        const result = {
            kind: PAGE_RESULT.ERROR,
            operation: "page_load",
            stage: "shell",
            status: null,
            code: "shell_failed"
        };
        reportSafely(reportError, result, cause ?? result);
        return result;
    }
    function showShellError(app, error) {
        const result = shellError(error);
        app.pageStatus = "error";
        app.pageError = result;
        return result;
    }
    function releaseGlobalListeners() {
        const hashHandler = hashChangeHandler;
        hashChangeHandler = null;
        if (hashHandler) windowRef.removeEventListener("hashchange", hashHandler);
        const media = desktopMedia;
        const mediaHandler = desktopMediaHandler;
        desktopMedia = null;
        desktopMediaHandler = null;
        media?.removeEventListener("change", mediaHandler);
        const unsubscribe = removeSessionExpiredListener;
        removeSessionExpiredListener = null;
        try {
            unsubscribe?.();
        } catch (error) {
            shellError(error);
        }
        try {
            session?.guard.destroy();
        } catch (error) {
            shellError(error);
        }
    }
    const state = {
        navigationSections,
        currentPage: defaultPage,
        currentRoute: routes[defaultPage],
        story,
        mobileMenuOpen: false,
        sidebarCollapsed: false,
        pageStatus: "idle",
        pageError: null,
        sessionExpired: false,
        sessionChecking: false,
        sessionCheckFailed: false,
        signOutPending: false,
        signOutFailed: false,
        userName: "",
        userMenuOpen: false,
        get pageLoading() {
            return this.pageStatus === "loading";
        },
        get currentPageNotExists() {
            return this.pageStatus === "not_found";
        },
        get currentPageLoadError() {
            return this.pageStatus === "error";
        },
        get signOutFailedMessage() {
            return this.sessionExpired ? "Sign-out with the identity provider could not be confirmed. Your sign-in there may still be active." : "Sign-out could not be confirmed. Try again.";
        },
        get sidebarToggleLabel() {
            return this.sidebarCollapsed ? "Expand navigation" : "Collapse navigation";
        },
        init() {
            if (destroyed || initialized) return;
            initialized = true;
            try {
                if (session) {
                    removeSessionExpiredListener = session.onExpired((reason => {
                        if (destroyed || this.sessionExpired) return;
                        this.sessionExpired = true;
                        this.sessionChecking = false;
                        this.sessionCheckFailed = false;
                        this.mobileMenuOpen = false;
                        this.userMenuOpen = false;
                        this.pageStatus = "idle";
                        this.userName = "";
                        Alpine.store?.("toast")?.clear();
                        try {
                            router.destroy();
                        } catch (error) {
                            shellError(error);
                        } finally {
                            releaseGlobalListeners();
                        }
                        try {
                            void Promise.resolve(session.reloadForSignIn(reason)).catch((error => shellError(error)));
                        } catch (error) {
                            shellError(error);
                        }
                    }));
                    session.guard.start((status => {
                        if (destroyed || this.sessionExpired) return;
                        this.sessionChecking = status === "checking";
                        this.sessionCheckFailed = status === "error";
                    }));
                    void this.loadUserName();
                }
                hashChangeHandler = () => {
                    if (destroyed || this.sessionExpired) return;
                    this.currentPage = parseRoute(windowRef.location.hash, defaultPage);
                    this.mobileMenuOpen = false;
                    void this.loadPage();
                };
                windowRef.addEventListener("hashchange", hashChangeHandler);
                desktopMedia = windowRef.matchMedia?.("(min-width: 761px)") ?? null;
                desktopMediaHandler = event => {
                    if (event.matches) this.mobileMenuOpen = false;
                };
                desktopMedia?.addEventListener("change", desktopMediaHandler);
                if (!windowRef.location.hash) {
                    windowRef.history.replaceState(windowRef.history.state, "", `#/${defaultPage}`);
                }
                this.currentPage = parseRoute(windowRef.location.hash, defaultPage);
                onInitialized({
                    kind: "ready"
                });
                void this.loadPage();
            } catch (error) {
                const result = showShellError(this, error);
                try {
                    router.destroy();
                } catch (cleanupError) {
                    shellError(cleanupError);
                }
                releaseGlobalListeners();
                onInitialized(result);
            }
        },
        async loadPage() {
            if (destroyed || this.sessionExpired) return;
            try {
                const pageName = this.currentPage;
                this.currentRoute = findRoute(routes, pageName) ?? notFoundRoute;
                this.pageStatus = "loading";
                this.pageError = null;
                const result = await router.mountPage(pageName);
                if (destroyed || this.sessionExpired || result?.kind === PAGE_RESULT.STALE || result?.kind === PAGE_RESULT.DESTROYED) return;
                if (result?.kind === PAGE_RESULT.READY) {
                    this.pageStatus = "ready";
                    return;
                }
                if (result?.kind === PAGE_RESULT.ERROR) {
                    this.pageStatus = "error";
                    this.pageError = result;
                    return;
                }
                if (result?.kind === PAGE_RESULT.NOT_FOUND) {
                    this.pageStatus = "not_found";
                    return;
                }
                return showShellError(this, new Error(`Unexpected page load result: ${String(result?.kind)}`));
            } catch (error) {
                if (destroyed || this.sessionExpired) return;
                return showShellError(this, error);
            }
        },
        onBtnToggleSidebar() {
            this.sidebarCollapsed = !this.sidebarCollapsed;
        },
        onBtnToggleMobileMenu() {
            this.mobileMenuOpen = !this.mobileMenuOpen;
            if (this.mobileMenuOpen) this.$nextTick?.((() => this.$refs?.menuFirstLink?.focus()));
        },
        closeMobileMenu() {
            if (!this.mobileMenuOpen) return;
            this.mobileMenuOpen = false;
            this.$nextTick?.((() => this.$refs?.menuButton?.focus()));
        },
        getDiagnostics() {
            return readDiagnostics();
        },
        async loadUserName() {
            if (!session?.loadUserDetail) return;
            try {
                const userName = await session.loadUserDetail();
                if (!destroyed && !this.sessionExpired) this.userName = userName;
            } catch (error) {
                shellError(error);
            }
        },
        onBtnToggleUserMenu() {
            if (destroyed || this.sessionExpired) return;
            this.userMenuOpen = !this.userMenuOpen;
        },
        closeUserMenu() {
            this.userMenuOpen = false;
        },
        async onBtnSignOut() {
            if (destroyed || this.signOutPending || this.sessionExpired || !session) return;
            try {
                this.userMenuOpen = false;
                this.signOutPending = true;
                this.signOutFailed = false;
                await session.signOut((() => !destroyed));
            } catch (error) {
                reportSafely(reportError, {
                    operation: "logout",
                    stage: error?.stage ?? "ui_update",
                    status: error?.status ?? null,
                    code: error?.code ?? "logout_failed"
                }, error);
                if (!destroyed && (!this.sessionExpired || error?.status === 200)) this.signOutFailed = true;
            } finally {
                if (!destroyed) this.signOutPending = false;
            }
        },
        async onBtnCheckSession() {
            try {
                if (!destroyed && !this.sessionExpired) await (session?.guard.check());
            } catch (error) {
                showShellError(this, error);
            }
        },
        onBtnSignInAgain() {
            if (destroyed) return;
            try {
                windowRef.location.reload();
            } catch (error) {
                shellError(error);
            }
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            try {
                router.destroy();
            } catch (error) {
                shellError(error);
            } finally {
                releaseGlobalListeners();
            }
        }
    };
    return state;
}
