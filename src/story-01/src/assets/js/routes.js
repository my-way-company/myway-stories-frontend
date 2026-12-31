export const routes = Object.freeze({
    home: {
        navSection: "Story One",
        navLabel: "Home",
        title: "A deliberate first step",
        subtitle: "A static Alpine.js application with a future-facing structure.",
        fragment: "./pages/home/home.html",
        module: "./pages/home/home.js"
    },
    tasks: {
        navSection: "Story One",
        navLabel: "Tasks",
        title: "Hard-coded tasks",
        subtitle: "Local state only. No request, persistence, or identity yet.",
        fragment: "./pages/tasks/tasks.html",
        module: "./pages/tasks/tasks.js"
    }
});

export const DEFAULT_PAGE = "home";

export const API_PREFIX = null;

export const STORY = Object.freeze({
    documentTitle: "My Way — Story One",
    eyebrow: "My Way · Story One",
    label: "Story 01",
    scopeTitle: "Static frontend",
    scopeDetail: "Alpine.js · no API · no auth"
});

export const notFoundRoute = Object.freeze({
    title: "Page not found",
    subtitle: "The requested story page is unavailable."
});
