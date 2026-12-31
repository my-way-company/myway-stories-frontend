import { test, expect, openTasks } from "../fixtures.js";

for (const width of [ 320, 761 ]) {
    test(`a card with long unbroken text fits at ${width} px`, (async ({page, api}) => {
        api.tasks = [ {
            ...api.tasks[0],
            title: "W".repeat(120),
            description: "W".repeat(500),
            area: "W".repeat(40),
            nextStep: "W".repeat(120)
        } ];
        await page.setViewportSize({
            width,
            height: 900
        });
        await openTasks(page);
        const layout = await page.locator(".task-card").first().evaluate((card => {
            const root = card.ownerDocument.documentElement;
            const brokenWords = [];
            for (const element of card.querySelectorAll(".task-card__status, .task-card__action")) {
                const walker = card.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
                for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                    for (const match of node.data.matchAll(/\S+/g)) {
                        const range = card.ownerDocument.createRange();
                        range.setStart(node, match.index);
                        range.setEnd(node, match.index + match[0].length);
                        if (range.getClientRects().length > 1) brokenWords.push(match[0]);
                    }
                }
            }
            return {
                cardFits: card.scrollWidth <= card.clientWidth,
                pageFits: root.scrollWidth <= root.clientWidth,
                brokenWords
            };
        }));
        expect(layout).toEqual({
            cardFits: true,
            pageFits: true,
            brokenWords: []
        });
    }));
}
