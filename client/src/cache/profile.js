import { authFetch } from "../auth/webSession";
import { cache, httpError, postLists } from "./client";

export const myProfile = {
    queryKey: ["me"],
    queryFn: async ({ signal }) => {
        const response = await authFetch((import.meta.env.VITE_API_URL || "") + "/api/users/me", { signal });
        if (!response.ok) throw httpError(response, "Profile unavailable");
        const body = await response.json();
        if (!body.success || !body.user?.id) throw new Error("Profile unavailable");
        return body.user;
    }
};
export function saveProfile(user) {
    const current = cache.getQueryData(myProfile.queryKey);
    if (!current || current.id !== user.id) return;
    cache.cancelQueries({ queryKey: myProfile.queryKey });
    cache.setQueryData(myProfile.queryKey, { ...current, ...user });
    if ((user.username && user.username !== current.username) ||
        (user.profilePicture !== undefined && user.profilePicture !== current.profilePicture)) {
        cache.invalidateQueries({ predicate: query =>
            postLists.has(query.queryKey[0]) || ["post", "stories"].includes(query.queryKey[0]) });
    }
    cache.setQueryData(["profile", "me"], prev => prev ? {
        ...prev,
        username: user.username ?? prev.username,
        profilePicture: user.profilePicture ?? prev.profilePicture,
        bio: user.bio ?? prev.bio
    } : prev);
}
