import { useRef, useEffect, useLayoutEffect, useState } from "react";
import { Keyboard, SendHorizontal, X, StickerIcon } from "lucide-react";
import { useMobileBack } from "../../hooks/useMobileBack";
import StickerPreview from "./StickerPreview";
import StickerTray from "./StickerTray";
import { Quote } from "./MessageTools";
import { messageId } from "./interactions";
import { VoiceComposer } from "./VoiceComposer";
import { PhotoComposer } from "./ChatPhoto";
import "../../styles/phase3.css";

function MessageInput({
    owner,
    message,
    setMessage,
    onSend, onQueue, actions, group = false, enabled = true,
    recipientId,
    onTyping,
    onStopTyping
}) {
    const [expanded, setOpen] = useState(false);
    const open = enabled && expanded;
    const [file, setFile] = useState(null);
    const [warning, setWarning] = useState(false);
    const inputRef = useRef(null);
    const toggleRef = useRef(null);
    const tray = useRef(null);
    const caret = useRef(null);
    const typingTimeoutRef = useRef(null);
    const callbacksRef = useRef({});
    const replyTo = messageId(actions.reply);

    function showFile(image) {
        if (!image || !enabled) return;
        setOpen(false);
        setFile(image);
    }
    function paste(event) {
        const transfer = event.clipboardData || event.dataTransfer;
        if (!transfer) return;
        const image = Array.from(transfer.files).find(item => item.type.startsWith("image/"))
            || Array.from(transfer.items || []).find(item => item.type.startsWith("image/"))?.getAsFile();
        if (image) { event.preventDefault(); showFile(image); }
    }
    const send = stickerId => {
        if (enabled && onSend({ stickerId, replyTo })) actions.cancelReply();
    };
    const queue = (kind, blob) => {
        onQueue(kind, blob, replyTo);
        actions.cancelReply();
    };

    useMobileBack(open, () => setOpen(false));
    useEffect(() => {
        const warn = () => setWarning(true);
        window.addEventListener("chatnova:sticker-save-failed", warn);
        return () => window.removeEventListener("chatnova:sticker-save-failed", warn);
    }, []);

    useEffect(() => {
        if (!open) return;
        function outside(event) {
            // The click can replace the sticker SVG before it bubbles to document.
            const path = event.composedPath();
            if (!path.includes(tray.current) && !path.includes(toggleRef.current)
                && !path.some(el => el.matches?.("dialog, .nova-compose"))) setOpen(false);
        }
        function escape(event) {
            if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
                setOpen(false);
                toggleRef.current?.focus({ preventScroll: true });
            }
        }
        document.addEventListener("click", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("click", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    function toggleTray() {
        if (open) {
            setOpen(false);
            // Android requires focus inside the original tap to reopen the IME.
            inputRef.current?.focus({ preventScroll: true });
        } else {
            inputRef.current?.blur();
            setOpen(true);
        }
    }

    useEffect(() => {
        callbacksRef.current = {
            onTyping,
            onStopTyping
        };
    }, [onTyping, onStopTyping]);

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
        if (!enabled || !message.trim()) return;

        setOpen(false);
        stopTyping();
        send();
        inputRef.current?.focus({ preventScroll: true });
    };

    function insertEmoji({ emoji }) {
        const field = inputRef.current;
        if (!enabled || !field) return;
        const start = field.selectionStart ?? message.length;
        const end = field.selectionEnd ?? start;
        const next = message.slice(0, start) + emoji + message.slice(end);
        if (next.length > field.maxLength) return;
        caret.current = start + emoji.length;
        setMessage(next);
        if (next === message) {
            field.setSelectionRange(caret.current, caret.current);
            caret.current = null;
        }
    }
    useLayoutEffect(() => {
        // Keep the selection without focusing the field while the tray is open.
        if (caret.current === null) return;
        inputRef.current?.setSelectionRange(caret.current, caret.current);
        caret.current = null;
    }, [message]);

    const handleKeyDown = (e) => {
        if (e.key === "Escape") {
            setOpen(false);
        }

        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (!group || window.matchMedia("(pointer:fine)").matches)) {
            e.preventDefault();
            handleSend();
        }
    };

    const Field = group ? "textarea" : "input";
    return (
        <>
            {warning && <p className="sticker-warning" role="alert">Sticker sent, but it couldn’t be saved on this device.
                <button type="button" onClick={() => setWarning(false)}>Dismiss</button></p>}
            <div className="nova-compose">
                {file && <StickerPreview enabled={enabled} file={file} onClose={() => setFile(null)}
                    onSend={blob => { queue("sticker", blob); setFile(null); }} />}
                {actions.reply && <div className="reply-strip">
                    <Quote row={actions.reply} onJump={() => actions.jump(replyTo)} />
                    <button type="button" onClick={actions.cancelReply} aria-label="Cancel reply"><X size={18} /></button>
                </div>}
                <div className="message-input-area">
                    <button ref={toggleRef} type="button" className="input-action emoji-toggle"
                        disabled={!enabled} title={open ? "Show keyboard" : "Stickers and emoji"}
                        aria-label={open ? "Show keyboard" : "Stickers and emoji"} aria-expanded={open}
                        onPointerDown={event => event.preventDefault()} onClick={toggleTray}>
                        {open ? <Keyboard size={22} /> : <StickerIcon size={21} />}
                    </button>

                    <Field
                        ref={inputRef}
                        {...(group ? { id: "group-text", rows: 1, maxLength: 4000 } : { type: "text", maxLength: 16000 })}
                        dir="auto" disabled={!enabled} onBlur={stopTyping}
                        aria-label="Message" placeholder="Message..."
                        value={message}
                        onFocus={() => setOpen(false)}
                        onDragOver={event => {
                            if (event.dataTransfer.types.includes("Files")) event.preventDefault();
                        }}
                        onPaste={paste} onDrop={paste} enterKeyHint={group ? "enter" : "send"}
                        onChange={handleChange}
                        onKeyDown={handleKeyDown}
                    />
                    <PhotoComposer connected={enabled} onQueue={queue} />

                    {message.trim() ? <button
                        type="button"
                        className="send-button"
                        onPointerDown={event => {
                            if (event.button === 0 && document.activeElement === inputRef.current) event.preventDefault();
                        }}
                        onMouseDown={event => event.preventDefault()}
                        onClick={handleSend}
                        disabled={!enabled}
                        aria-label="Send message"
                    >
                        <SendHorizontal size={19} />
                    </button> : <VoiceComposer connected={enabled} onQueue={queue} />}
                </div>
            </div>
            {open && <StickerTray key={owner} tray={tray} owner={owner} onClose={() => setOpen(false)}
                onPreview={showFile} onPaste={paste} onSticker={send} onSaved={blob => queue("sticker", blob)}
                onEmoji={insertEmoji}/>}
        </>
    );
}

export default MessageInput;
