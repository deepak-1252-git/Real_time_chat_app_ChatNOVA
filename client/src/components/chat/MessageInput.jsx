import StickerPreview from "./StickerPreview";
import { formats } from "../media/stickers";
import { Sticker, Quote } from "./MessageTools";
import { messageId, stickerIds } from "./interactions";
import "../../styles/phase3.css";   
import { useTheme } from "../../theme";
import Modal from "../media/Modal";
import { usePhone } from "../../hooks/useMobileBack";
import { useRef, useEffect, useState } from "react";
import { VoiceComposer } from "./VoiceComposer";
import { PhotoComposer } from "./ChatPhoto";
import { lazy, Suspense } from "react";
import { ImagePlus, Smile, SendHorizontal, X, StickerIcon } from "lucide-react";
const EmojiPicker = lazy(() => import("emoji-picker-react"));

function MessageInput({
    message,
    setMessage,
    onSend, onQueue, actions, group = false, enabled = true,
    recipientId,
    onTyping,
    onStopTyping
}) {
    const [stickers, setStickers] = useState(true);
    const [file, setFile] = useState(null);
    const pickerInput = useRef(null);
    function showFile(image) {
        if (!image || !enabled) return;
        setShowEmojiPicker(false);
        setFile(image);
    }
    function paste(event) {
        const image = Array.from(event.clipboardData.files).find(item => item.type.startsWith("image/"));
        if (image) { event.preventDefault(); showFile(image); }
    }
    const phone = usePhone();
    const replyTo = messageId(actions.reply);
    const send = stickerId => {
        if (enabled && onSend({ stickerId, replyTo })) {
            actions.cancelReply();
            setShowEmojiPicker(false);
        }
    };
    const queue = (kind, blob) => {
        onQueue(kind, blob, replyTo);
        actions.cancelReply();
    };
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
        if (!enabled || !message.trim()) return;

        setShowEmojiPicker(false);
        stopTyping();
        send();
        inputRef.current?.focus({ preventScroll: true });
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

        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (!group || window.matchMedia("(pointer:fine)").matches)) {
            e.preventDefault();
            handleSend();
        }
    };

    const picker = <div className="nova-picker">
        <div className="picker-tabs">
            <button type="button" aria-pressed={stickers} onClick={() => setStickers(true)}>Stickers</button>
            <button type="button" aria-pressed={!stickers} onClick={() => setStickers(false)}>Emoji</button>
        </div>
        {stickers && <button className="import-sticker" type="button" onClick={() => pickerInput.current?.click()}>
            <ImagePlus size={19} /> Choose a sticker from photos
        </button>}
        {stickers ? <div className="sticker-grid">{stickerIds.map(id =>
            <button key={id} type="button" aria-label={"Send " + id + " sticker"} onClick={() => send(id)}>
                <Sticker id={id} /></button>)}</div> : <Suspense fallback={<span role="status">Loading emoji…</span>}>
            <EmojiPicker onEmojiClick={handleEmojiClick} height={phone ? "min(380px, 72dvh)" : 350}
                theme={theme} width="100%" searchPlaceHolder="Search emoji..." autoFocusSearch={!phone}
                previewConfig={{ showPreview: false }} />
        </Suspense>}</div>;

    const Field = group ? "textarea" : "input";
    return (
        <div className="nova-compose">
            <input ref={pickerInput} type="file" hidden accept={formats} aria-label="Choose sticker file"
                onChange={e => { showFile(e.target.files?.[0]); e.target.value = ""; }} />
            {file && <StickerPreview enabled={enabled} file={file} onClose={() => setFile(null)}
                onSend={blob => { queue("sticker", blob); setFile(null); }} />}
            {actions.reply && <div className="reply-strip">
                <Quote row={actions.reply} onJump={() => actions.jump(replyTo)} />
                <button type="button" onClick={actions.cancelReply} aria-label="Cancel reply"><X size={18} /></button>
            </div>}
            <div className="message-input-area">
                <div className="emoji-picker-wrapper" ref={emojiPickerRef}>

                    <button
                        type="button"
                        className="input-action emoji-toggle"
                        disabled={!enabled} title="Emoji and stickers"
                        aria-label="Choose emoji"
                        aria-expanded={showEmojiPicker}
                        onClick={() => { setStickers(true); setShowEmojiPicker(prev => !prev); }}
                    >
                        <StickerIcon size={21} />
                    </button>

                    {showEmojiPicker && (phone
                        ? <Modal label="Choose emoji" className="emoji-sheet" onDismiss={() => setShowEmojiPicker(false)}>
                            {picker}
                        </Modal>
                        : <div className="emoji-picker-popup">{picker}</div>)}

                </div>

                <Field
                    ref={inputRef}
                    {...(group ? { id: "group-text", rows: 1, maxLength: 4000 } : { type: "text", maxLength: 16000 })}
                    dir="auto" disabled={!enabled} onBlur={stopTyping}
                    aria-label="Message" placeholder="Message..."
                    value={message}
                    onPaste={paste} enterKeyHint={group ? "enter" : "send"}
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
    );
}

export default MessageInput;