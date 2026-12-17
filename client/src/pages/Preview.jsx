import { Link } from "react-router-dom";

export default function Preview() {
    return (
        <main className="design-preview">
            <header>
                <Link to="/">← Welcome</Link>
                <span>Interactive preview · Sample data</span>
                <Link to="/login">Sign in</Link>
            </header>
            <iframe
                title="ChatNOVA interactive design preview"
                sandbox="allow-scripts allow-forms"
                src="/design-preview.html"
            />
        </main>
    );
}
