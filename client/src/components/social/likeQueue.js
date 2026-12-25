export function likedState(state, liked) {
    return { liked, count: Math.max(0, state.count + Number(liked) - Number(state.liked)) };
}

// Exactly one writer per queue. Taps update the intended state immediately.
// A burst that returns to the in-flight target needs no additional write.
export function likeQueue(read, write, display, settle) {
    let running = false, target;
    async function process() {
        running = true;
        let confirmed = read();
        try {
            while (confirmed.liked !== target) {
                const sent = target;
                const result = await write(sent);
                confirmed = result;
                if (sent === target && confirmed.liked !== target) throw Error("Like not confirmed");
                if (confirmed.liked !== target) display(likedState(confirmed, target));
            }
            settle(confirmed);
        } catch (error) {
            settle(confirmed, error);
        } finally {
            running = false;
        }
    }
    return (onlyLike = false) => {
        const current = running ? target : read().liked;
        if (onlyLike && current) return;
        target = !current;
        const previous = read();
        if (!running) void process();
        display(likedState(previous, target));
    };
}
