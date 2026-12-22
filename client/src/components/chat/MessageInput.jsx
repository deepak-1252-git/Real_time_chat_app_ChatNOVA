import { android } from "../../android/bridge";
import { useTheme } from "../../theme";
import Modal from "../media/Modal";
import { usePhone } from "../../hooks/useMobileBack";
import { useRef, useEffect, useState } from "react";
import { VoiceComposer } from "./VoiceComposer";
import { PhotoComposer } from "./ChatPhoto";
import { lazy, Suspense } from "react";
import { Smile, SendHorizontal } from "lucide-react";
const EmojiPicker = lazy(() => import("emoji-picker-react"));

function MessageInput({
    message, connected,
    setMessage,
    onSend, onQueue,
    recipientId,
    onTyping,
    onStopTyping
}) {
    const phone = usePhone();
    const theme = useTheme();
    const typingTimeoutRef = useRef(null);
    const callbacksRef = useRef({});
    const inputRef = useRef(null);
    const emojiPickerRef = useRef(null);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);

    useEffect(() => {
        callbacksRef.current = {
            onTyping,
            onStopTyping
        };
    }, [onTyping, onStopTyping]);

    useEffect(() => {
        if (!showEmojiPicker || phone) return;

        const handleOutsideClick = (event) => {
            if (!emojiPickerRef.current?.contains(event.target)) {
                setShowEmojiPicker(false);
            }
        };

        document.addEventListener("pointerdown", handleOutsideClick);

        return () => {
            document.removeEventListener("pointerdown", handleOutsideClick);
        };
    }, [showEmojiPicker, phone]);

    useEffect(() => {
        return () => {
            if (typingTimeoutRef.current) {
                clearTimeout(typingTimeoutRef.current);
            }

            callbacksRef.current.onStopTyping?.(recipientId);
        };
    }, [recipientId]);

    const stopTyping = () => {
        if (typingTimeoutRef.current) {
            clearTimeout(typingTimeoutRef.current);
            typingTimeoutRef.current = null;
        }

        if (recipientId) {
            callbacksRef.current.onStopTyping?.(recipientId);
        }
    };

    const handleChange = (e) => {
        const val = e.target.value;

        setMessage(val);

        if (!recipientId) return;

        if (val.trim()) {
            callbacksRef.current.onTyping?.(recipientId);

            if (typingTimeoutRef.current) {
                clearTimeout(typingTimeoutRef.current);
            }

            typingTimeoutRef.current = setTimeout(() => {
                callbacksRef.current.onStopTyping?.(recipientId);
                typingTimeoutRef.current = null;
            }, 1000);
        } else {
            stopTyping();
        }
    };

    const handleSend = () => {
        if (!message.trim()) return;

        setShowEmojiPicker(false);
        stopTyping();
        onSend();
    };

    const handleEmojiClick = (emojiData) => {
        const emoji = emojiData.emoji;
        const input = inputRef.current;

        const start = input?.selectionStart ?? message.length;
        const end = input?.selectionEnd ?? message.length;

        const updatedMessage =
            message.slice(0, start) +
            emoji +
            message.slice(end);

        setMessage(updatedMessage);
        if (phone) setShowEmojiPicker(false);

        requestAnimationFrame(() => {
            input?.focus();

            const cursorPosition = start + emoji.length;

            input?.setSelectionRange(
                cursorPosition,
                cursorPosition
            );
        });
    };

    const handleKeyDown = (e) => {
        if (e.key === "Escape") {
            setShowEmojiPicker(false);
        }

        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            handleSend();
        }
    };

    const picker = <Suspense fallback={<span role="status">Loading emoji…</span>}>
        <EmojiPicker onEmojiClick={handleEmojiClick} height={phone ? "min(380px, 72dvh)" : 350}
            theme={theme} width="100%" searchPlaceHolder="Search emoji..." autoFocusSearch={!phone}
            previewConfig={{ showPreview: false }} />
    </Suspense>;

    return (
        <div className="message-input-area">

            <PhotoComposer connected={connected} onQueue={onQueue} />
            <VoiceComposer connected={connected} onQueue={onQueue} />
            {!android && <div className="emoji-picker-wrapper" ref={emojiPickerRef}>

                <button
                    type="button"
                    className="input-action emoji-toggle"
                    title="Choose emoji"
                    aria-label="Choose emoji"
                    aria-expanded={showEmojiPicker}
                    onClick={() =>
                        setShowEmojiPicker(prev => !prev)
                    }
                >
                    <Smile size={21} />
                </button>

                {showEmojiPicker && (phone
                    ? <Modal label="Choose emoji" className="emoji-sheet" onDismiss={() => setShowEmojiPicker(false)}>
                        {picker}
                    </Modal>
                    : <div className="emoji-picker-popup">{picker}</div>)}

            </div>}

            <input
                ref={inputRef}
                type="text"
                aria-label="Message" placeholder="Message..."
                value={message}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
            />

            <button
                type="button"
                className="send-button"
                onClick={handleSend}
                disabled={!connected || !message.trim()}
                aria-label="Send message"
            >
                <SendHorizontal size={19} />
            </button>

        </div>
    );
}

export default MessageInput;