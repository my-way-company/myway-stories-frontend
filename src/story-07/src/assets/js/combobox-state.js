import { sortData } from "./data-state.js";

export function createComboboxState(id, defaultSortColumn, defaultSortDirection = "asc", defaultIsAutocomplete = true, overrides = {}) {
    const state = {
        sortColumn: defaultSortColumn,
        sortDirection: defaultSortDirection,
        isAutocomplete: defaultIsAutocomplete,
        isOpen: false,
        data: [],
        value: null,
        filterQuery: "",
        highlightedIndex: -1,
        get selected() {
            return this.data.find((row => row.id === this.value)) ?? null;
        },
        get inputText() {
            return this.isOpen && this.isAutocomplete ? this.filterQuery : this.selected?.label ?? "";
        },
        get dataFilteredSorted() {
            const rows = this.sortColumn ? sortData(this.data, this.sortColumn, this.sortDirection) : this.data;
            const needle = this.filterQuery.trim().toLowerCase();
            return needle ? rows.filter((row => row.label.toLowerCase().includes(needle))) : rows;
        },
        get isMenuVisible() {
            return this.isOpen && this.dataFilteredSorted.length > 0;
        },
        optionId(row) {
            return `${id}-opt-${row.id}`;
        },
        get activeOptionId() {
            const row = this.dataFilteredSorted[this.highlightedIndex];
            return row ? this.optionId(row) : null;
        },
        onBtnOpen() {
            if (this.isOpen) return;
            this.filterQuery = "";
            this.isOpen = true;
            this.highlightedIndex = -1;
        },
        onBtnToggle() {
            if (this.isOpen) this.onBtnClose(); else this.onBtnOpen();
        },
        onBtnClose() {
            if (!this.isOpen) return;
            const query = this.filterQuery.trim().toLowerCase();
            const match = query ? this.data.find((row => row.label.toLowerCase() === query)) : null;
            if (match) this.value = match.id;
            this.isOpen = false;
            this.filterQuery = "";
            this.highlightedIndex = -1;
        },
        onBtnClear() {
            this.value = null;
            this.filterQuery = "";
            this.highlightedIndex = -1;
        },
        onBtnSelect(row) {
            this.value = row.id;
            this.isOpen = false;
            this.filterQuery = "";
            this.highlightedIndex = -1;
        },
        onInputQuery(text) {
            this.filterQuery = text;
            this.isOpen = true;
            this.highlightedIndex = -1;
        },
        onKeydownArrowDown() {
            if (!this.isOpen) {
                this.onBtnOpen();
                this.highlightedIndex = 0;
                return;
            }
            this.highlightedIndex = Math.min(this.highlightedIndex + 1, this.dataFilteredSorted.length - 1);
        },
        onKeydownArrowUp() {
            if (!this.isOpen) return;
            this.highlightedIndex = Math.max(this.highlightedIndex - 1, 0);
        },
        onKeydownEnter() {
            const row = this.dataFilteredSorted[this.highlightedIndex];
            if (this.isOpen && row) this.onBtnSelect(row);
        },
        onKeydownEscape(event) {
            if (!this.isOpen) return;
            event.stopPropagation();
            this.onBtnClose();
        }
    };
    Object.defineProperties(state, Object.getOwnPropertyDescriptors(overrides));
    return state;
}
