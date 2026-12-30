const seconds = 72 * 60 * 60;
const chatLifetime = seconds * 1000;

// Never drop a live TTL index. Migrate it before Mongoose creates the
// remaining indexes, including on installations that disable autoIndex.
async function ensureChatIndexes(model) {
    await model.init();
    let indexes;
    try { indexes = await model.collection.indexes(); }
    catch (error) {
        if (error.code !== 26) throw error;
        indexes = [];
    }
    const current = indexes.find(i => i.key.createdAt === 1 && Object.keys(i.key).length === 1);
    if (current && current.expireAfterSeconds !== seconds) {
        await model.db.db.command({ collMod: model.collection.name,
            index: { name: current.name, expireAfterSeconds: seconds } });
    }
    await model.createIndexes();
}

module.exports = { seconds, chatLifetime, ensureChatIndexes };
