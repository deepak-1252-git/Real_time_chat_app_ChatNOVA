import { hasMobileLayer } from "../../hooks/useMobileBack";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, Check, ChevronRight, CirclePlus, Images, ImagePlus, MessageCircle, RotateCcw } from "lucide-react";
import { postPath, storyPath } from "../../auth/postLinks";
import { SendPhotoDialog } from "../chat/ChatPhoto";
import Avatar from "../globalcomp/Avatar";
import PostComposer from "../social/PostComposer";
import StoryComposer from "../social/StoryComposer";
import LiveCamera from "./LiveCamera";
import { PhotoDialog } from "./PhotoDialog";
import { checkDimensions } from "./photoLimits";
import { validPhoto } from "./transfer";
import "../../styles/camera.css";

const titles = { camera: "Camera", choose: "Camera", preview: "Share photo", chat: "Choose a connection", done: "Shared" };

function Recipients({ contacts, loading, error, onRetry, onSelect }) {
    const [search, setSearch] = useState("");
    const query = search.trim().toLocaleLowerCase();
    const matches = contacts.filter(person => person.username.toLocaleLowerCase().includes(query));
    return <div className="camera-recipients">
        <input type="search" aria-label="Find a connection" placeholder="Find a connection"
            value={search} onChange={event => setSearch(event.target.value)}/>
        {loading ? <p role="status">Loading connections…</p> :
            error ? <><p role="alert">Couldn’t load connections.</p><button type="button" onClick={onRetry}>Retry</button></> :
            !matches.length ? <p role="status">{contacts.length ? "No matching connections." : "Connect with someone to send a photo."}</p> :
            matches.map(person => <button key={person.userId} type="button" onClick={() => onSelect(person.userId)}>
                <Avatar src={person.profilePicture} name={person.username} size={36}/>
                <strong dir="auto">{person.username}</strong>
                <ChevronRight aria-hidden="true"/>
            </button>)}
    </div>;
}

function Preview({ photo, onError, onChoose, onRetake, onGallery }) {
    const [url, setUrl] = useState("");
    const [ready, setReady] = useState(false);
    useEffect(() => {
        let active = true, source;
        async function prepare() {
            checkDimensions(await photo.arrayBuffer());
            if (!active) return;
            source = URL.createObjectURL(photo);
            setUrl(source);
        }
        prepare().catch(err => { if (active) onError(err.status ? err.message : "Choose another photo."); });
        return () => { active = false; if (source) URL.revokeObjectURL(source); };
    }, [photo, onError]);

    return <div className="camera-preview">
        <div className="camera-image">
            {url && <img src={url} alt="Photo preview" onLoad={() => setReady(true)}
                onError={() => onError("Could not open this photo. Try another JPEG or PNG.")}/>}
            {!ready && <span role="status">Preparing photo…</span>}
        </div>
        <div className="camera-destinations">
            <button type="button" disabled={!ready} onClick={() => onChoose("chat")}><MessageCircle /> Chat</button>
            <button type="button" disabled={!ready} onClick={() => onChoose("story")}><CirclePlus /> Story</button>
            <button type="button" disabled={!ready} onClick={() => onChoose("post")}><ImagePlus /> Post</button>
        </div>
        <div className="camera-tools">
            <button type="button" onClick={onRetake}><RotateCcw /> Retake</button>
            <button type="button" onClick={onGallery}><Images /> Gallery</button>
        </div>
    </div>;
}

export default function CameraDialog({ contacts, loading, error, onRetry, connected, onSent, onClose }) {
    const camera = useRef(null), gallery = useRef(null);
    const live = Boolean(navigator.mediaDevices?.getUserMedia);
    const [step, setStep] = useState(live ? "camera" : "choose");
    const [photo, setPhoto] = useState(null);
    const [problem, setProblem] = useState("");
    const [peer, setPeer] = useState("");
    const [shared, setShared] = useState(null);
    const recipient = contacts.find(person => person.userId === peer);

    const failed = useCallback(message => {
        setProblem(message);
        setPhoto(null);
        setStep("choose");
    }, []);
    function select(file) {
        if (!file) return;
        if (!validPhoto(file)) return failed("Choose a JPEG or PNG up to 10 MB.");
        setProblem("");
        setPhoto(file);
        setStep("preview");
    }
    function pick(event) {
        select(event.target.files?.[0]);
        event.target.value = "";
    }
    function chooseGallery() {
        if (step === "camera") setStep("choose");
        gallery.current.click();
    }
    function retake() {
        if (live) {
            setProblem("");
            setPhoto(null);
            setStep("camera");
        } else camera.current.click();
    }
    function published(id) {
        setShared({ story: step === "story", id });
        setPhoto(null);
        setStep("done");
    }
    function preview() { setPeer(""); setStep("preview"); }

    if (step === "story") return <StoryComposer initialPhoto={photo} onClose={preview} onPublished={published}/>;
    if (step === "post") return <PostComposer initialPhoto={photo} onClose={preview} onPublished={published}/>;
    if (step === "chat" && recipient) return <SendPhotoDialog key={peer} peer={peer} recipient={recipient.username}
        file={photo} connected={connected} onClose={() => setPeer("")} onSent={onSent}/>;

    return <PhotoDialog className="camera-dialog" label="Camera" title={titles[step]} closeLabel="Close camera"
        onBack={step === "chat" ? preview : null} onDismiss={onClose}>
        <input ref={gallery} hidden type="file" accept="image/jpeg,image/png" aria-label="Gallery photo" onChange={pick}/>
        <input ref={camera} hidden type="file" capture="environment" accept="image/*" aria-label="Camera photo" onChange={pick}/>
        {step === "camera" && <LiveCamera onPhoto={select} onError={failed} onGallery={chooseGallery}/>}
        {step === "choose" && <div className="story-choice">
            <Camera size={44} aria-hidden="true"/>
            <h3>Choose a photo</h3>
            {problem && <p role="alert">{problem}</p>}
            <button className="story-primary" type="button" onClick={chooseGallery}><Images /> Choose from gallery</button>
            <button type="button" onClick={retake}><Camera /> Open camera</button>
            <small>JPEG or PNG · Up to 10 MB</small>
        </div>}
        {step === "preview" && <Preview photo={photo} onError={failed} onRetake={retake}
            onGallery={chooseGallery} onChoose={setStep}/>}
        {step === "chat" && <Recipients contacts={contacts} loading={loading} error={error} onRetry={onRetry} onSelect={setPeer}/>}
        {step === "done" && <div className="story-choice">
            <Check size={44} aria-hidden="true"/>
            <h3 role="status">{shared.story ? "Story shared" : "Post published"}</h3>
            <Link replace={hasMobileLayer()} to={shared.story ? storyPath(shared.id) : postPath(shared.id)} onClick={onClose}>
                {shared.story ? "View story" : "View post"}
            </Link>
            <button className="story-primary" type="button" onClick={onClose}>Done</button>
        </div>}
    </PhotoDialog>;
}
