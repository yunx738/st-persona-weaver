// Luker's legacy callPopup resolves on Close but keeps its contents in a
// shared, hidden #shadow_popup. Some hosts instead remove the content directly.
export function trackPopup(root, completion, onClose) {
    const overlay = root.closest('#shadow_popup');
    const observer = new MutationObserver(isOpen);
    let closed = false;

    function close() {
        if (closed) return;
        closed = true;
        observer.disconnect();
        try {
            onClose();
        } finally {
            // Never clear a shared dialog that might now contain another popup.
            root.remove();
        }
    }

    function isOpen() {
        if (!closed && (!root.isConnected || overlay?.hidden || overlay?.style.display === 'none')) {
            close();
        }
        return !closed;
    }

    observer.observe(root.ownerDocument.body, { childList: true, subtree: true });
    if (overlay) observer.observe(overlay, { attributes: true, attributeFilter: ['style', 'hidden'] });
    completion?.then?.(close, close);
    return { root, isOpen };
}
