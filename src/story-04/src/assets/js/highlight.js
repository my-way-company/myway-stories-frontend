export function renderHighlight(element, queryTerm, value) {
    const text = String(value ?? "");
    const documentRef = element.ownerDocument;
    const fragment = documentRef.createDocumentFragment();
    if (queryTerm) {
        const q = queryTerm.toLowerCase();
        const lower = text.toLowerCase();
        let pos = 0;
        while (pos < text.length) {
            const idx = lower.indexOf(q, pos);
            if (idx === -1) break;
            if (idx > pos) fragment.append(text.slice(pos, idx));
            const mark = documentRef.createElement("mark");
            mark.className = "highlight";
            mark.textContent = text.slice(idx, idx + q.length);
            fragment.append(mark);
            pos = idx + q.length;
        }
        if (pos < text.length) fragment.append(text.slice(pos));
    } else if (text) {
        fragment.append(text);
    }
    element.replaceChildren(fragment);
}
