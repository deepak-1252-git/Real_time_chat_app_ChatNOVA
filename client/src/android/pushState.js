// Chat only needs the current state to avoid playing a second foreground
// sound. Keep the native notifications plugin out of the web chat bundle.
const listeners = new Set();
let state = "checking";

export const getPushState = () => state;
export function subscribePush(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
export function setPushState(next) {
    if (state === next) return;
    state = next;
    listeners.forEach(listener => listener());
}
