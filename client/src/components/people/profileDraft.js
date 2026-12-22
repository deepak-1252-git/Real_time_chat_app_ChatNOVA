export function profileDraft(profile) {
    const bio = profile.bio?.trim();
    const fallback = profile.intro?.trim();
    return {
        username: profile.username,
        bio: bio || fallback || "",
        bioAudience: !bio && fallback && profile.introAudience !== "everyone" ? "self" : "everyone"
    };
}
