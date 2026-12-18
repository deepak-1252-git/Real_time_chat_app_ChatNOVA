import PhotoViewer from "../globalcomp/PhotoViewer";
import { useMedia } from "../../cache/useMedia";
import { postsApi, storiesApi } from "./postsApi";

export default function PostPhoto({ post, story = false, overlay = false }) {
    const request = story ? storiesApi : postsApi;
    const { url, error, open } = useMedia(["media", story ? "story" : "post", post._id],
        signal => request(post._id + "/photo", { signal }));
    return <div className={overlay ? "post-image story-photo" : "post-image"}>{url ? <PhotoViewer src={url} alt={post.alt} caption={overlay ? post.caption : undefined} /> :
        error ? <><span>{error}</span><button type="button" onClick={open}>Retry photo</button></> :
        <span>Loading photo…</span>}</div>;
}
