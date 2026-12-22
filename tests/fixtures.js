// A tiny season: Mark 1:1-3 with questions on verses 1 and 2
export const verseCounts = new Map([["41-mark:1", 3], ["41-mark:2", 2]]);
export const bookNames = new Map([["41-mark", "Mark"]]);
const q = (id, verse, difficulty, points = 1) => ({
  id, ref: { startVerse: verse, endVerse: verse }, question: `Q ${id}?`, answer: `answer ${id}`, points, difficulty,
});
export const chapters = new Map([
  ["41-mark:1", { questions: [q("a", 1, "hard", 3), q("b", 1, "easy"), q("c", 1, "medium", 2), q("d", 2, "easy")] }],
  ["41-mark:2", { questions: [q("e", 1, "easy")] }],
]);
