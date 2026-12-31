export const routes = Object.freeze({
    home: {
        navSection: "Story Seven",
        navLabel: "Home",
        title: "Tests for the task board",
        subtitle: "The Story Two application, checked in a real browser.",
        fragment: "./pages/home/home.html",
        module: "./pages/home/home.js"
    },
    tasks: {
        navSection: "Story Seven",
        navLabel: "Tasks",
        title: "API-backed tasks",
        subtitle: "The same task board the tests drive, unchanged from Story Two.",
        fragment: "./pages/tasks/tasks.html",
        module: "./pages/tasks/tasks.js"
    }
});

export const DEFAULT_PAGE = "home";

export const API_PREFIX = "/api/v1/";

export const STORY = Object.freeze({
    documentTitle: "My Way — Story Seven",
    eyebrow: "My Way · Story Seven",
    label: "Story 07",
    scopeTitle: "Browser and end-to-end tests",
    scopeDetail: "Alpine.js · REST API · Playwright"
});

export const notFoundRoute = Object.freeze({
    title: "Page not found",
    subtitle: "The requested story page is unavailable."
});
