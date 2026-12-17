import { Phone, PhoneOff, Video } from "lucide-react";
import Avatar from "../globalcomp/Avatar";

function IncomingCallOverlay({
    caller,
    displayName,
    profilePicture,
    callType,
    onAccept,
    onReject
}) {
    return (
        <div className="call-test-overlay">

            <div className="call-test-box">

                <Avatar
                    src={profilePicture}
                    name={displayName || caller}
                    className="call-avatar"
                    size={80}
                />

                <h2>
                    {displayName || caller}
                </h2>

                <p>
                    Incoming{" "}
                    {callType === "audio"
                        ? "Audio"
                        : "Video"}{" "}
                    Call
                </p>

                <div className="incoming-call-actions">

                    <button
                        type="button"
                        className="accept-call-button"
                        onClick={onAccept}
                    >
                        {callType === "video" ? <Video size={20}/> : <Phone size={20}/>} Accept
                    </button>

                    <button
                        type="button"
                        className="reject-call-button"

                        onClick={onReject}
                    >
                        <PhoneOff size={20}/> Decline
                    </button>

                </div>

            </div>

        </div>
    );
}

export default IncomingCallOverlay;