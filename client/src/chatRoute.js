// The responsive rules loaded by main.jsx must remain after the base styles
// on both a cold launch and a client-side transition from sign-in.
import "./styles/groups.css";
import "./styles/people-search.css";
import "./styles/inbox-navigation.css";
import "./styles/safety.css";
import "./styles/text-overlay.css";
import "./styles/chat-photo.css";
import "./styles/photo-editor.css";
import "./styles/story-composer.css";
import "./styles/camera.css";
import "./styles/message-report.css";
import "./styles/conversation.css";
import "./components/calls/device-check.css";
import "./styles/chat.css";
import "./styles/profilemenu.css";
import "./styles/sidebar.css";
import "./styles/calls.css";
import "./styles/globalcom.css";
import "./styles/variables.css";
import "./styles/inbox.css";

export const loadChat = () => import("./pages/Chat");
export function prepareChat() {
    // A speculative failure should still allow a normal route load.
    void loadChat().catch(() => {});
}
