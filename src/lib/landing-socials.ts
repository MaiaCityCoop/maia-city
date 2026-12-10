// I-364: the landing's social links as tiles of its hex grid. Five cells, low-high-low-high-low
// (YouTube, TikTok, Instagram, X, LinkedIn): Instagram on the base row with YouTube and LinkedIn.
// Each cell is [column, row] from the middle column's base cell; odd columns sit half a row lower
// on the grid, so the middle column must land on an even one. The box, every tile's place in it
// and the snapping anchor follow from the cells: change the cells and the rest moves with them.

export const SOCIAL_CELLS: readonly (readonly [number, number])[] = [
	[-2, 0],
	[-1, -0.5],
	[0, 0],
	[1, -0.5],
	[2, 0]
];
const BASE_ROW = 0;
const TOP_ROW = Math.min(...SOCIAL_CELLS.map((c) => c[1]));
const LEFT_COL = Math.min(...SOCIAL_CELLS.map((c) => c[0]));
const RIGHT_COL = Math.max(...SOCIAL_CELLS.map((c) => c[0]));

/** The socials' box and places on a grid of tiles r wide (corner radius), col apart, row tall. */
export function socialLayout(r: number, col: number, row: number) {
	return {
		width: (RIGHT_COL - LEFT_COL) * col + 2 * r,
		height: (BASE_ROW - TOP_ROW + 1) * row,
		left: (i: number) => (SOCIAL_CELLS[i][0] - LEFT_COL) * col,
		top: (i: number) => (SOCIAL_CELLS[i][1] - TOP_ROW) * row,
		/** The middle column's base cell centre, from the box's top left corner. */
		anchor: { x: -LEFT_COL * col + r, y: (BASE_ROW - TOP_ROW + 0.5) * row }
	};
}
