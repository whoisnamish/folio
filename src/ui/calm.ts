/**
 * The glass engine is a big piece of code with shaders to compile. It loads once the first screen has
 * finished arriving, so opening Folio stays smooth; until then controls show their plain look.
 */
import { lazy, type ComponentType } from "react";
let open: () => void = () => {};
const calm = new Promise<void>((r) => { open = r; });
/** The first screen has landed (or someone has already reached for a control): bring the glass in. */
export const bringGlass = () => open();
export const lazyGlass = <P,>(load: () => Promise<ComponentType<P>>) => lazy(() => calm.then(load).then((c) => ({ default: c })));
