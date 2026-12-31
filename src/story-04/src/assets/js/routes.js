export const routes = Object.freeze({
    home: {
        navSection: "Story Four",
        navLabel: "Home",
        title: "Private tasks behind sign-in",
        subtitle: "A Keycloak sign-in in front of a private API, with no OAuth tokens in the browser.",
        fragment: "./pages/home/home.html",
        module: "./pages/home/home.js"
    },
    tasks: {
        navSection: "Story Four",
        navLabel: "Tasks",
        title: "Authenticated tasks",
        subtitle: "Private tasks for the signed-in user.",
        fragment: "./pages/tasks/tasks.html",
        module: "./pages/tasks/tasks.js"
    }
});

export const DEFAULT_PAGE = "home";

export const API_PREFIX = "/api/v1/story-04/";

export const SESSION = Object.freeze({
    signOutHostGroups: Object.freeze([ {
        hostnames: [ "example.my-way.local", "auth.my-way.local" ],
        extraPorts: [ "8443" ]
    }, {
        hostnames: [ "example.my-way.company", "auth.my-way.company" ],
        extraPorts: []
    } ])
});

export const STORY = Object.freeze({
    documentTitle: "My Way — Story Four",
    eyebrow: "My Way · Story Four",
    label: "Story 04",
    scopeTitle: "Private API + sign-in",
    scopeDetail: "Alpine.js · REST API · session sign-in"
});

export const notFoundRoute = Object.freeze({
    title: "Page not found",
    subtitle: "The requested story page is unavailable."
});
