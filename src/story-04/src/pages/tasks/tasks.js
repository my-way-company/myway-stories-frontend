import { createComboboxState } from "../../assets/js/combobox-state.js";

import { createDataState } from "../../assets/js/data-state.js";

import { createDialogState } from "../../assets/js/dialog-state.js";

import { reportSafely } from "../../assets/js/diagnostics.js";

import { errorMessage } from "../../assets/js/requester.js";

import { createTasksApi } from "./tasks.api.js";

import { AREA_TONE_OPTIONS, emptyForm, formToPayload, taskToForm } from "./tasks.logic.js";

const MESSAGE_SAVED_REFRESH_FAILED = "The change was saved, but the list could not be refreshed. Try loading again.";

const MESSAGE_MISSING_REFRESH_FAILED = "The item is no longer available, and the list could not be refreshed. Try loading again.";

function emptyCacheCounters() {
    return {
        filtered: {
            reads: 0,
            recomputes: 0
        },
        sorted: {
            reads: 0,
            recomputes: 0
        },
        paginated: {
            reads: 0,
            recomputes: 0
        }
    };
}

function copyCacheCounters(counters) {
    return {
        filtered: {
            ...counters.filtered
        },
        sorted: {
            ...counters.sorted
        },
        paginated: {
            ...counters.paginated
        }
    };
}

const CACHE_STEPS = [ {
    step: "filtered",
    getter: "dataFiltered"
}, {
    step: "sorted",
    getter: "dataFilteredSorted"
}, {
    step: "paginated",
    getter: "dataFilteredSortedPaginated"
} ];

function countCacheReads(page, onRead) {
    for (const {step, getter} of CACHE_STEPS) {
        const {get} = Object.getOwnPropertyDescriptor(page, getter);
        Object.defineProperty(page, getter, {
            configurable: true,
            enumerable: true,
            get() {
                const previous = this._cache[step];
                const result = get.call(this);
                onRead(this, step, result !== previous);
                return result;
            }
        });
    }
    return page;
}

const tasksApis = new WeakMap;

function sharedTasksApi(request) {
    if (!tasksApis.has(request)) tasksApis.set(request, createTasksApi(request));
    return tasksApis.get(request);
}

export function createTasksPage({request, notify = () => {}, confirmDelete = () => false, reportError = () => {}} = {}) {
    const tasksApi = sharedTasksApi(request);
    let destroyed = false;
    let loadId = 0;
    let loadController = null;
    let cacheCounters = emptyCacheCounters();
    let cacheStatsSyncQueued = false;
    async function mutate(page, operation, {dialog = null, fallback, onSuccess} = {}) {
        if (page.mutationPending) return {
            kind: "ignored"
        };
        const version = dialog?.version;
        page.mutationPending = true;
        page.error = "";
        if (dialog) {
            dialog.saving = true;
            dialog.error = "";
        }
        try {
            let response;
            try {
                response = await operation();
            } catch (error) {
                reportSafely(reportError, {
                    operation: "mutation",
                    stage: "write",
                    code: error?.code ?? "unexpected",
                    status: error?.status ?? null
                }, error);
                const message = errorMessage(error, fallback, {
                    write: true
                });
                if (dialog?.isOpen && dialog.version === version) dialog.error = message; else page.error = message;
                return {
                    kind: "error"
                };
            }
            if (response !== null) onSuccess?.();
            if (dialog && dialog.version === version) dialog.onBtnClose();
            const result = await page.loadData();
            if (result.kind === "error") {
                page.error = response === null ? MESSAGE_MISSING_REFRESH_FAILED : MESSAGE_SAVED_REFRESH_FAILED;
                return {
                    kind: "error"
                };
            }
            return {
                kind: result.kind === "ready" ? "ready" : "stale"
            };
        } finally {
            page.mutationPending = false;
            if (dialog) dialog.saving = false;
        }
    }
    function countCacheRead(page, step, recomputed) {
        if (destroyed) return;
        cacheCounters[step].reads++;
        if (recomputed) cacheCounters[step].recomputes++;
        if (cacheStatsSyncQueued) return;
        cacheStatsSyncQueued = true;
        queueMicrotask((() => {
            cacheStatsSyncQueued = false;
            if (!destroyed) page.cacheStats = copyCacheCounters(cacheCounters);
        }));
    }
    const tasksPage = createDataState("title", "asc", {
        activeFilter: "all",
        viewMode: "cards",
        pagination: {
            page: 1,
            perPage: 5
        },
        loadStatus: "idle",
        hasLoadedTasks: false,
        loadError: "",
        error: "",
        mutationPending: false,
        taskDialog: createDialogState(emptyForm),
        cacheStats: emptyCacheCounters(),
        comboboxAreaTone() {
            return createComboboxState("task-area-tone", null, "asc", true, {
                data: AREA_TONE_OPTIONS
            });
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
        get loading() {
            return this.loadStatus === "loading";
        },
        init() {
            void this.loadData();
        },
        async loadData() {
            if (destroyed) return {
                kind: "destroyed"
            };
            const id = ++loadId;
            try {
                loadController?.abort();
                loadController = new AbortController;
                this.loadStatus = "loading";
                this.loadError = "";
                const tasks = await tasksApi.list({
                    signal: loadController.signal
                });
                if (destroyed || id !== loadId) return {
                    kind: "stale"
                };
                this.data = tasks;
                this.pagination.page = Math.min(this.pagination.page, this.paginationTotalPages);
                this.hasLoadedTasks = true;
                this.loadStatus = "ready";
                return {
                    kind: "ready"
                };
            } catch (error) {
                if (destroyed || id !== loadId) return {
                    kind: "stale"
                };
                reportSafely(reportError, {
                    operation: "task_read",
                    stage: "read",
                    code: error?.code ?? "unexpected",
                    status: error?.status ?? null
                }, error);
                this.loadError = errorMessage(error, "Failed to load tasks.");
                this.loadStatus = "error";
                return {
                    kind: "error"
                };
            }
        },
        onBtnReloadTasks() {
            this.error = "";
            return this.loadData();
        },
        destroy() {
            destroyed = true;
            loadController?.abort();
        },
        get activeCount() {
            return this.data.filter((task => !task.completed)).length;
        },
        get completedCount() {
            return this.data.filter((task => task.completed)).length;
        },
        get filterDescription() {
            const count = this.dataFiltered.length;
            const scope = this.activeFilter === "active" ? "active work" : this.activeFilter === "completed" ? "completed work" : "the full task board";
            const searchSuffix = this.filterQueryValue ? ` matching “${this.filterQueryValue}”` : "";
            return `Showing ${count} ${count === 1 ? "task" : "tasks"} from ${scope}${searchSuffix}.`;
        },
        onBtnToggleTask(taskId) {
            const task = this.data.find((item => item.id === taskId));
            if (!task) return;
            const payload = {
                ...formToPayload(taskToForm(task)),
                completed: !task.completed
            };
            const message = task.completed ? `Reopened: ${task.title}` : `Completed: ${task.title}`;
            return mutate(this, (() => tasksApi.update(taskId, payload)), {
                fallback: "Failed to update the task.",
                onSuccess: () => notify(message, {
                    tone: "success"
                })
            });
        },
        onBtnSaveTask() {
            const dialog = this.taskDialog;
            let payload;
            try {
                payload = formToPayload(dialog.data);
            } catch (error) {
                dialog.error = errorMessage(error, "Check the task fields.");
                return;
            }
            const taskId = dialog.data.id;
            const operation = taskId === undefined ? () => tasksApi.create(payload) : () => tasksApi.update(taskId, payload);
            return mutate(this, operation, {
                dialog,
                fallback: "Failed to save the task."
            });
        },
        onBtnDeleteTask(taskId) {
            if (!confirmDelete("Delete this task? This cannot be undone.")) return;
            return mutate(this, (() => tasksApi.remove(taskId)), {
                dialog: this.taskDialog,
                fallback: "Failed to delete the task."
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
        },
        onBtnResetCacheStats() {
            cacheCounters = emptyCacheCounters();
            this.cacheStats = emptyCacheCounters();
        }
    });
    return countCacheReads(tasksPage, countCacheRead);
}

export const page = Object.freeze({
    component: "tasksPage",
    create: createTasksPage
});
