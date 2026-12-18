import "../../styles/text-overlay.css";

export default function TextOverlay({ text }) {
    const caption = text?.trim();
    if (!caption) return null;
    const size = caption.length > 240 ? "long" : caption.length > 95 ? "medium" : "short";
    return <span className="media-overlay" data-size={size} dir="auto">{caption}</span>;
}
