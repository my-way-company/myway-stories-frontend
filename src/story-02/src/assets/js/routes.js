export const routes = Object.freeze({
    home: {
        navSection: "Story Two",
        navLabel: "Home",
        title: "From browser state to an API",
        subtitle: "The Story One shell, with tasks stored behind a backend API.",
        fragment: "./pages/home/home.html",
        module: "./pages/home/home.js"
    },
    tasks: {
        navSection: "Story Two",
        navLabel: "Tasks",
        title: "API-backed tasks",
        subtitle: "Task changes are saved through the same-origin API.",
        fragment: "./pages/tasks/tasks.html",
        module: "./pages/tasks/tasks.js"
    }
});

export const DEFAULT_PAGE = "home";

export const API_PREFIX = "/api/v1/";

export const STORY = Object.freeze({
    documentTitle: "My Way — Story Two",
    eyebrow: "My Way · Story Two",
    label: "Story 02",
    scopeTitle: "Backend API + persistence",
    scopeDetail: "Alpine.js · REST API · no auth"
});

export const notFoundRoute = Object.freeze({
    title: "Page not found",
    subtitle: "The requested story page is unavailable."
});
