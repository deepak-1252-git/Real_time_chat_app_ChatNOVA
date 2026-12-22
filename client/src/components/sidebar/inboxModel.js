export const normalize = value => value.trim().replace(/^@/, "").toLowerCase();

export function conversations(contacts, groups, previews, query, online) {
    const term = normalize(query);
    const rows = [];
    for (const contact of contacts) {
        if (online && contact.status !== "online") continue;
        if (!contact.username.toLowerCase().includes(term)) continue;
        rows.push({ key: "dm:" + contact.userId, contact, name: contact.username, last: previews[contact.userId] });
    }
    if (!online) for (const group of groups) {
        if (group.name.toLowerCase().includes(term)) {
            rows.push({ key: "group:" + group.id, group, name: group.name, last: group.last });
        }
    }
    // Empty chats go after active ones. Prefix IDs since the two collections are independent.
    const stamp = row => Date.parse(row.last?.createdAt) || 0;
    return rows.sort((a, b) => stamp(b) - stamp(a) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

export function newPeople(people, contacts, query) {
    const term = normalize(query);
    const connected = new Set(contacts.map(person => String(person.userId)));
    return people.filter(person => person.relation !== "connected" && !connected.has(String(person.userId)) &&
        person.username.toLowerCase().includes(term));
}
