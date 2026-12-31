import { renderHighlight } from "./highlight.js";

const collator = new Intl.Collator("en", {
    sensitivity: "base",
    numeric: true
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

function isoDateTime(value) {
    if (typeof value !== "string" || !ISO_DATE.test(value)) return null;
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? null : time;
}

const FILTER_OPERATORS = new Map([ [ "string", new Set([ "=", "!=", "contains", "startsWith", "endsWith" ]) ], [ "number", new Set([ "=", "!=", ">", "<", ">=", "<=" ]) ], [ "boolean", new Set([ "=", "!=" ]) ], [ "date", new Set([ "=", "!=", ">", "<", ">=", "<=" ]) ] ]);

export function matchFilter(item, filter) {
    const {name, type, operator = "=", value} = filter;
    if (!FILTER_OPERATORS.get(type)?.has(operator)) throw new TypeError(`Unsupported filter operator "${operator}" for type "${type}".`);
    if (value === undefined || value === null || value === "") return true;
    const itemValue = item?.[name];
    switch (type) {
      case "string":
        {
            const left = String(itemValue ?? "").toLowerCase();
            const right = String(value).toLowerCase();
            if (operator === "=") return left === right;
            if (operator === "!=") return left !== right;
            if (operator === "startsWith") return left.startsWith(right);
            if (operator === "endsWith") return left.endsWith(right);
            return left.includes(right);
        }

      case "number":
        {
            const left = Number(itemValue);
            const right = Number(value);
            if (operator === ">") return left > right;
            if (operator === "<") return left < right;
            if (operator === ">=") return left >= right;
            if (operator === "<=") return left <= right;
            if (operator === "!=") return left !== right;
            return left === right;
        }

      case "boolean":
        {
            const left = Boolean(itemValue);
            const right = Boolean(value);
            return operator === "!=" ? left !== right : left === right;
        }

      case "date":
        {
            const left = new Date(itemValue).getTime();
            const right = new Date(value).getTime();
            if (operator === ">") return left > right;
            if (operator === "<") return left < right;
            if (operator === ">=") return left >= right;
            if (operator === "<=") return left <= right;
            if (operator === "!=") return left !== right;
            return left === right;
        }

      default:
        return true;
    }
}

export function sortData(data, sortColumn, sortDirection) {
    const direction = sortDirection === "desc" ? -1 : 1;
    return [ ...data ].sort(((a, b) => {
        const va = a?.[sortColumn];
        const vb = b?.[sortColumn];
        if (typeof va === "boolean" || typeof vb === "boolean") return (Number(Boolean(vb)) - Number(Boolean(va))) * direction;
        if (typeof va === "number" && typeof vb === "number") return (va - vb) * direction;
        const da = isoDateTime(va);
        const db = isoDateTime(vb);
        if (da !== null && db !== null) return (da - db) * direction;
        return collator.compare(String(va ?? ""), String(vb ?? "")) * direction;
    }));
}

function pageSize(perPage) {
    return Number.isInteger(perPage) && perPage > 0 ? perPage : 1;
}

function countPages(itemCount, perPage) {
    return Math.max(1, Math.ceil(itemCount / pageSize(perPage)));
}

export function paginateData(data, page, perPage) {
    const size = pageSize(perPage);
    const totalPages = countPages(data.length, perPage);
    const safePage = Math.min(Math.max(1, Number.isInteger(page) ? page : 1), totalPages);
    return data.slice((safePage - 1) * size, safePage * size);
}

export function createDataState(defaultSortColumn, defaultSortDirection = "asc", overrides = {}) {
    const state = {
        data: [],
        filter: [],
        filterQueryValue: "",
        sortColumn: defaultSortColumn,
        sortDirection: defaultSortDirection,
        pagination: {
            page: 1,
            perPage: 25
        },
        parent: null,
        _cache: {
            dataRef: null,
            filterSignature: null,
            filtered: [],
            filteredRef: null,
            sortColumn: null,
            sortDirection: null,
            sorted: [],
            sortedRef: null,
            page: null,
            perPage: null,
            paginated: []
        },
        get _effectiveFilter() {
            return this.filter.map((f => {
                if (f.queryField) return {
                    ...f,
                    value: String(this.filterQueryValue ?? "").trim()
                };
                if (f.stateField) return {
                    ...f,
                    value: this[f.stateField] ?? ""
                };
                if (f.parentField && this.parent) return {
                    ...f,
                    value: f.parentField.split(".").reduce(((obj, key) => obj?.[key]), this.parent) ?? ""
                };
                return f;
            }));
        },
        get dataFiltered() {
            const cache = this._cache;
            if (!Array.isArray(this.filter) || this.filter.length === 0) {
                cache.dataRef = this.data;
                cache.filterSignature = null;
                cache.filtered = this.data;
                return this.data;
            }
            const activeFilters = this._effectiveFilter;
            const filterSignature = JSON.stringify(activeFilters);
            if (cache.dataRef === this.data && cache.filterSignature === filterSignature) {
                return cache.filtered;
            }
            const andFilters = activeFilters.filter((f => !f.queryField));
            const orFilters = activeFilters.filter((f => f.queryField));
            const filteredData = this.data.filter((item => {
                const andMatch = andFilters.every((filter => matchFilter(item, filter)));
                const orMatch = orFilters.length === 0 || orFilters.some((filter => matchFilter(item, filter)));
                return andMatch && orMatch;
            }));
            cache.dataRef = this.data;
            cache.filterSignature = filterSignature;
            cache.filtered = filteredData;
            return cache.filtered;
        },
        get dataFilteredSorted() {
            const cache = this._cache;
            const filteredData = this.dataFiltered;
            if (cache.filteredRef === filteredData && cache.sortColumn === this.sortColumn && cache.sortDirection === this.sortDirection) {
                return cache.sorted;
            }
            cache.filteredRef = filteredData;
            cache.sortColumn = this.sortColumn;
            cache.sortDirection = this.sortDirection;
            cache.sorted = this.sortColumn ? sortData(filteredData, this.sortColumn, this.sortDirection) : filteredData;
            return cache.sorted;
        },
        get dataFilteredSortedPaginated() {
            const cache = this._cache;
            const sortedData = this.dataFilteredSorted;
            const isCached = cache.sortedRef === sortedData && cache.page === this.pagination.page && cache.perPage === this.pagination.perPage;
            if (isCached) {
                return cache.paginated;
            }
            cache.sortedRef = sortedData;
            cache.page = this.pagination.page;
            cache.perPage = this.pagination.perPage;
            cache.paginated = paginateData(sortedData, this.pagination.page, this.pagination.perPage);
            return cache.paginated;
        },
        get paginationTotalPages() {
            return countPages(this.dataFilteredSorted.length, this.pagination.perPage);
        },
        onBtnChangeSortDirection(columnName) {
            if (this.sortColumn === columnName) {
                this.sortDirection = this.sortDirection === "asc" ? "desc" : "asc";
            } else {
                this.sortColumn = columnName;
                this.sortDirection = "asc";
            }
            this.pagination.page = 1;
        },
        onBtnPaginatePrevPage() {
            if (this.pagination.page > 1) this.pagination.page--;
        },
        onBtnPaginateNextPage() {
            if (this.pagination.page < this.paginationTotalPages) this.pagination.page++;
        },
        onBtnClearSearch() {
            this.filterQueryValue = "";
            this.pagination.page = 1;
        },
        onInputSearch() {
            this.pagination.page = 1;
        },
        sortColumnIcon(columnName) {
            if (this.sortColumn !== columnName) return "↕";
            return this.sortDirection === "asc" ? "↑" : "↓";
        },
        sortAriaSort(columnName) {
            if (this.sortColumn !== columnName) return "none";
            return this.sortDirection === "asc" ? "ascending" : "descending";
        },
        renderHighlight
    };
    Object.defineProperties(state, Object.getOwnPropertyDescriptors(overrides));
    return state;
}
