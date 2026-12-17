import { useEffect, useState } from "react";


function Avatar({
    src,
    name = "User",
    size = 44,
    className = "",
    title,
    isOnline = false
}) {
    const [imageFailed, setImageFailed] = useState(false);

    useEffect(() => {
        setImageFailed(false);
    }, [src]);

    const showImage = typeof src === "string" && src.trim() !== "" && !imageFailed;

    const words = (name || "User").trim().split(/\s+/u);
    const initials = (words.length > 1 ? words[0][0] + words.at(-1)[0] : words[0].slice(0, 2)).toUpperCase();
    const colors = [["#059669","#0f766e"],["#2563eb","#4338ca"],["#9333ea","#6d28d9"],["#c2410c","#a16207"]];
    const palette = colors[Array.from(name || "User").reduce((n, char) => n + char.codePointAt(0), 0) % colors.length];
    return (
        <div
            className={`avatar-root ${className}`.trim()}
            style={{ width: size, height: size, minWidth: size, minHeight: size }}
            role="img"
            aria-label={`${name || "User"} avatar${isOnline ? ", online" : ""}`}
            title={title || name}
        >
            {showImage ? (
                <img
                    src={src}
                    alt=""
                    className="avatar-image"
                    onError={() => setImageFailed(true)}
                />
            ) : (
                <span className="avatar-fallback" aria-hidden="true" style={{ background: "linear-gradient(135deg," + palette.join(",") + ")", fontSize: Math.max(12, size * .32) }}>
                    {initials}
                </span>
            )}
            <span
                className={`status-dot ${isOnline ? "online" : "offline"}`}
                aria-label={isOnline ? "Online" : "Offline"}
                title={isOnline ? "Online" : "Offline"}
                style={{
                    position: "absolute",
                    right: 0,
                    bottom: 1,
                    width: 11,
                    height: 11,
                    border: "2px solid var(--chat-panel, #fff)",
                    borderRadius: "50%",
                    margin: 0
                }}
            />

        </div>
    );
}

export default Avatar;
