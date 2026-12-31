import { createDataState } from "../../assets/js/data-state.js";

const initialTasks = Object.freeze([ {
    id: 1,
    title: "Create the static application shell",
    description: "Set up the hash router, the shared navigation shell, and isolated page modules.",
    area: "Frontend",
    areaTone: "violet",
    nextStep: "Foundation established",
    completed: true
}, {
    id: 2,
    title: "Model the first visible workflow",
    description: "Use a small hard-coded task list to make the future persistence boundary obvious.",
    area: "Product",
    areaTone: "blue",
    nextStep: "Keep data local",
    completed: true
}, {
    id: 3,
    title: "Define the API contract",
    description: "Move task creation, status changes, and reads behind a versioned backend contract.",
    area: "Backend",
    areaTone: "orange",
    nextStep: "Story Two",
    completed: false
}, {
    id: 4,
    title: "Add an authenticated application boundary",
    description: "Use Keycloak only when there is a real backend and a protected resource to access.",
    area: "Security",
    areaTone: "green",
    nextStep: "Story Four",
    completed: false
}, {
    id: 5,
    title: "Turn expected behaviour into checks",
    description: "Add targeted automated tests after the routes and contracts are real and stable.",
    area: "Quality",
    areaTone: "rose",
    nextStep: "Story Seven",
    completed: false
}, {
    id: 6,
    title: "Define browser smoke-test scenarios",
    description: "Identify the first user paths that should become repeatable browser checks in the next quality-focused story.",
    area: "Quality",
    areaTone: "rose",
    nextStep: "Story Seven",
    completed: false
}, {
    id: 7,
    title: "Package the static frontend for delivery",
    description: "Prepare the application boundary that Story Nine will turn into a configured deployment artifact.",
    area: "Operations",
    areaTone: "blue",
    nextStep: "Story Nine",
    completed: false
} ]);

export function createTasksPage({notify = () => {}} = {}) {
    return createDataState("title", "asc", {
        activeFilter: "all",
        viewMode: "cards",
        pagination: {
            page: 1,
            perPage: 5
        },
        filter: [ {
            name: "title",
            type: "string",
            operator: "contains",
            queryField: true
        }, {
            name: "description",
            type: "string",
            operator: "contains",
            queryField: true
        }, {
            name: "area",
            type: "string",
            operator: "contains",
            queryField: true
        }, {
            name: "nextStep",
            type: "string",
            operator: "contains",
            queryField: true
        }, {
            name: "completed",
            type: "boolean",
            operator: "=",
            stateField: "completedFilterValue"
        } ],
        get completedFilterValue() {
            if (this.activeFilter === "active") return false;
            if (this.activeFilter === "completed") return true;
            return "";
        },
        async init() {
            await this.loadData();
        },
        async loadData() {
            this.data = initialTasks.map((task => ({
                ...task
            })));
        },
        get activeCount() {
            return this.data.filter((task => !task.completed)).length;
        },
        get completedCount() {
            return this.data.filter((task => task.completed)).length;
        },
        get filterDescription() {
            const count = this.dataFiltered.length;
            const scope = this.activeFilter === "active" ? "active work" : this.activeFilter === "completed" ? "completed work" : "the complete hard-coded story backlog";
            const searchSuffix = this.filterQueryValue ? ` matching “${this.filterQueryValue}”` : "";
            return `Showing ${count} ${count === 1 ? "task" : "tasks"} from ${scope}${searchSuffix}.`;
        },
        onBtnToggleTask(taskId) {
            const task = this.data.find((item => item.id === taskId));
            if (!task) return;
            this.data = this.data.map((item => item.id === taskId ? {
                ...item,
                completed: !item.completed
            } : item));
            this.pagination.page = Math.min(this.pagination.page, this.paginationTotalPages);
            notify(task.completed ? `Reopened: ${task.title}` : `Completed: ${task.title}`, {
                tone: "success"
            });
        },
        onBtnSetFilter(filterName) {
            this.activeFilter = filterName;
            this.pagination.page = 1;
        },
        onBtnSetViewMode(mode) {
            this.viewMode = mode;
        },
        sortAriaLabel(columnName, columnLabel) {
            if (this.sortColumn !== columnName) return `Sort by ${columnLabel}`;
            const nextDirection = this.sortDirection === "asc" ? "descending" : "ascending";
            return `Sort by ${columnLabel} ${nextDirection}`;
        },
        taskStatusLabel(task) {
            return task.completed ? "Complete" : "In progress";
        },
        onBtnResetFilters() {
            this.activeFilter = "all";
            this.filterQueryValue = "";
            this.pagination.page = 1;
        }
    });
}

export const page = Object.freeze({
    component: "tasksPage",
    create: createTasksPage
});
