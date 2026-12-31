import test from 'node:test';
import assert from 'node:assert/strict';
import { trackPopup } from '../popup-session.js';

for (const action of ['Close', 'Cancel', 'hide', 'remove']) {
    test('popup can reopen after ' + action + ' and ignores late completion', async t => {
        const original = globalThis.MutationObserver;
        t.after(() => { globalThis.MutationObserver = original; });
        let notify, resolve, released = 0;
        globalThis.MutationObserver = class {
            constructor(fn) { notify = fn; }
            observe() {}
            disconnect() {}
        };
        const shell = { style: { display: 'block' } };
        const root = {
            ownerDocument: { body: {} }, isConnected: true, closest: () => shell,
            remove() { this.isConnected = false; },
        };
        const completion = new Promise(r => { resolve = r; });
        const popup = trackPopup(root, completion, () => released++);
        assert.ok(popup.isOpen());
        if (action === 'hide') shell.style.display = 'none';
        else if (action === 'remove') root.isConnected = false;
        else resolve(action === 'Close');
        await Promise.resolve();
        notify();
        assert.equal(root.isConnected, false);
        assert.equal(popup.isOpen(), false);
        shell.style.display = 'block';
        const next = trackPopup({ ...root, isConnected: true }, null, () => released++);
        resolve(true);
        await Promise.resolve();
        assert.ok(next.isOpen());
        assert.equal(released, 1);
    });
}
