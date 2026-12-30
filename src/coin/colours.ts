/** A friend's colour, the same on their slice, their chip and in every list: the matte colours of Folio's cards. */
const MATTE = ["#8f3f1a", "#123f6e", "#0f5a40", "#78203a", "#126271", "#5c561d", "#3d4c5e", "#5d3524"];
export const friendColour = (slot: number | null | undefined) => MATTE[((slot ?? 1) - 1 + MATTE.length) % MATTE.length];
export const INK = "#14171d", GOLD = "#eebb62";
