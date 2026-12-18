const Connection = require("../models/Connection");
const { PUBLIC, CONNECTED, acceptedPeers } = require("./postAccess");

// A successful read subscribes that user's current sockets. Room names come
// from server-validated resources. Socket.IO clears membership on disconnect.
function watch(req, room) {
    req.app.locals.io?.in("user:" + req.user.userId).socketsJoin("read:" + room);
}

// Send small invalidation hints. HTTP still rechecks access before returning data.
async function notify(io, owner, audience, event) {
    const ownRoom = "user:" + owner;
    if (audience === PUBLIC) {
        const hidden = await Connection.peersWithStatus(owner, "blocked");
        const permitted = io.except(hidden.map(id => "user:" + id));
        // A deleted post can also be open by link or saved in a different tab.
        if (event.kind === "post" && event.deleted) permitted.emit("contentChanged", event);
        else {
            const rooms = event.kind === "post" ? ["read:feed", "read:posts:" + owner] :
                [event.kind === "comment" ? "read:comments:" + event.id : "read:intro:" + owner];
            permitted.to([ownRoom, ...rooms]).emit("contentChanged", event);
        }
    } else if (event.kind === "story" && audience === CONNECTED) {
        const peers = await acceptedPeers(owner);
        io.to([owner, ...peers].map(id => "user:" + id)).emit("contentChanged", event);
    } else {
        io.to(ownRoom).emit("contentChanged", event);
    }
}

function changed(req, item, kind, deleted = false) {
    const io = req.app.locals.io;
    if (!io) return;
    const owner = String(item.author);
    const event = { kind, owner, ...(item._id && { id: String(item._id) }), deleted };
    notify(io, owner, item.audience, event).catch(() => console.warn("Could not notify all active viewers."));
}

module.exports = { changed, watch };
