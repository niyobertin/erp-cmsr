import { openDB } from 'idb';
let db = null;
const open = () => (db ??= openDB('cmsr-pos', 1, { upgrade: (upgrade) => upgrade.createObjectStore('held', { keyPath: 'id' }) }));
export async function holdCart(cart) {
    const held = {
        id: crypto.randomUUID(),
        heldAt: new Date().toISOString(),
        label: cart.client.customer?.name ?? `${cart.lines.length} item${cart.lines.length === 1 ? '' : 's'}`,
        lines: cart.lines,
        client: cart.client,
        priceGroup: cart.priceGroup,
    };
    await (await open()).put('held', held);
    return held;
}
export async function listHeldCarts() {
    const all = (await (await open()).getAll('held'));
    return all.sort((a, b) => a.heldAt.localeCompare(b.heldAt));
}
/** Takes the cart out of the store (recall = it becomes the current cart again). */
export async function recallCart(id) {
    const store = await open();
    const held = (await store.get('held', id));
    if (!held)
        return null;
    await store.delete('held', id);
    return held;
}
//# sourceMappingURL=heldCarts.js.map