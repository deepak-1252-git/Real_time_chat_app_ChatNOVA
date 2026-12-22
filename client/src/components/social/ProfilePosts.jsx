
import PostCard from "./PostCard";
import MorePosts from "./MorePosts";
import { usePostPages } from "./usePostPages";
import "../../styles/profile-posts.css";

export default function ProfilePosts({ owner }) {
    const posts = usePostPages(owner);
    return <section className="profile-posts" aria-label="Photo posts">
        {posts.empty && <p>No posts to show.</p>}
        <div className="post-grid">{posts.entries.map(({ post, readAt }) =>
            <PostCard key={post._id} post={post} owner={owner === "me"} readAt={readAt} refresh={posts.refresh}/>
        )}</div>
        <MorePosts posts={posts}/>
    </section>;
}
