import { android } from "../android/bridge";
import { postPath, storyPath, profilePath, groupPath } from "../auth/postLinks";
import { signIn, signInWithGoogle } from "../auth/webSession";
import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import AuthShell from "../components/auth/AuthShell";
import GoogleSignIn from "../components/auth/GoogleSignIn";
import { Eye, EyeOff, Lock, Mail } from "lucide-react";

function Login({ prepareChat }) {
    const navigate = useNavigate();
    const query = new URLSearchParams(useLocation().search);
    const sessionEnded = query.get("reason") === "session-ended";
    const post = postPath(query.get("post")) || (postPath(query.get("feedPost")) ?
        "/chat?view=feed&post=" + query.get("feedPost") : null);
    const profile = profilePath(query.get("user"));
    const group = groupPath(query.get("group"));
    const story = storyPath(query.get("story"));
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [rememberMe, setRememberMe] = useState(true);

    const [visible, setVisible] = useState(false);
    const authenticate = async (credential) => {
        setError("");
        setLoading(true);
        if (!post && !story) prepareChat();
        try {
            if (credential) await signInWithGoogle(credential, rememberMe);
            else await signIn(email, password, rememberMe);
            const destination = post || story || profile || group;
            if (destination) navigate(destination, { replace: true });
            else navigate("/chat", { replace: android });
        } catch (error) {
            setError(error.message || "Could not sign in. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell>
            <section className="auth-pane" aria-labelledby="login-title">
                <h1 id="login-title">Welcome back</h1>
                <p>
                    {sessionEnded
                        ? "Your session ended. Sign in to continue."
                        : story
                          ? "Sign in to view stories."
                          : post
                            ? "Sign in to open this post."
                            : profile ? "Sign in to view this profile."
                              : group ? "Sign in to open this group." : "Sign in to continue your conversations."}
                </p>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        authenticate();
                    }}
                >
                    <label>
                        Email address
                        <span className="auth-input">
                            <Mail size={16} />
                            <input
                                type="email"
                                autoComplete="username"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@example.com"
                                required
                            />
                        </span>
                    </label>
                    <div>
                        <div className="auth-field-title">
                            <label htmlFor="password">Password</label>
                            <Link to="/forgot-password">Forgot password?</Link>
                        </div>
                        <div className="auth-input">
                            <Lock size={16} />
                            <input
                                id="password"
                                type={visible ? "text" : "password"}
                                value={password}
                                autoComplete="current-password"
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                required
                            />
                            <button
                                type="button"
                                aria-label={visible ? "Hide password" : "Show password"}
                                onClick={() => setVisible((v) => !v)}
                            >
                                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                    </div>
                    <label className="check-row">
                        <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                        />
                        Keep me signed in for 30 days on this device
                    </label>
                    {error && <div role="alert">{error}</div>}
                    <button disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
                </form>
                {import.meta.env.VITE_GOOGLE_SIGN_IN === "true" && (
                    <GoogleSignIn disabled={loading} onCredential={authenticate} />
                )}
                <p className="auth-foot">
                    Don’t have an account? <Link to="/register">Create an account</Link>
                </p>
            </section>
        </AuthShell>
    );
}
export default Login;
