import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT || 4173);

export default defineConfig({
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    outputDir: "./outputs/test-results",
    reporter: [ [ "list" ], [ "html", {
        open: "never",
        outputFolder: "./outputs/playwright-report"
    } ] ],
    use: {
        ...devices["Desktop Chrome"],
        trace: "retain-on-failure"
    },
    webServer: {
        command: "node server.js",
        url: `http://127.0.0.1:${port}/`,
        reuseExistingServer: true
    },
    projects: [ {
        name: "browser",
        testDir: "./specs",
        use: {
            baseURL: `http://127.0.0.1:${port}/`
        }
    }, {
        name: "e2e",
        testDir: "./e2e",
        use: {
            baseURL: process.env.E2E_BASE_URL || "http://localhost:8000/story-07/src/",
            ignoreHTTPSErrors: true
        }
    } ]
});
