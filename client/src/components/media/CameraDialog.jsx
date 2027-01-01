import { groupRequest } from "../groups/groupRequest";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronRight, CirclePlus, Images, ImagePlus, MessageCircle, RotateCcw, UsersRound } from "lucide-react";
import { SendPhotoDialog } from "../chat/ChatPhoto";
import Avatar from "../globalcomp/Avatar";
import PostComposer from "../social/PostComposer";
import StoryComposer from "../social/StoryComposer";
import LiveCamera from "./LiveCamera";
import PhotoStudio from "./PhotoStudio";
import { filterCSS, thumbnail } from "./photoFilters";
import { PhotoDialog } from "./PhotoDialog";
import { checkDimensions } from "./photoLimits";
import { validPhoto } from "./transfer";
import "../../styles/camera.css";

const titles = { camera: "Camera", choose: "Camera", preview: "Share photo", chat: "Choose a connection", group: "Choose a group" };

function Recipients({ contacts, loading, error, onRetry, onSelect, group }) {
    const [search, setSearch] = useState("");
    const query = search.trim().toLocaleLowerCase();
    const matches = contacts.filter(person => person.username.toLocaleLowerCase().includes(query));
    return <div className="camera-recipients">
        <input type="search" aria-label={group ? "Find a group" : "Find a connection"} placeholder={group ? "Find a group" : "Find a connection"}
            value={search} onChange={event => setSearch(event.target.value)}/>
        {loading ? <p role="status">Loading…</p> :
            error ? <><p role="alert">Couldn’t load recipients.</p><button type="button" onClick={onRetry}>Retry</button></> :
            !matches.length ? <p role="status">{contacts.length ? "No matches." : group ? "Join a group to send a photo." : "Connect with someone to send a photo."}</p> :
            matches.map(person => <button key={person.userId} type="button" onClick={() => onSelect(person.userId)}>
                <Avatar src={person.profilePicture} name={person.username} size={36}/>
                <strong dir="auto">{person.username}</strong>
                <ChevronRight aria-hidden="true"/>
            </button>)}
    </div>;
}

function Preview({ photo, onError, onChoose, onRetake, onGallery, mode, filter, galleryPhoto, onThumbnail }) {
    const [target, setTarget] = useState(mode);
    const [image, setImage] = useState(null);
    const [loaded, setLoaded] = useState(null);
    const url = image?.photo === photo ? image.url : "";
    const ready = !!url && loaded === url;
    useEffect(() => {
        let active = true, source;
        async function prepare() {
            checkDimensions(await photo.arrayBuffer());
            if (!active) return;
            source = URL.createObjectURL(photo);
            setImage({ photo, url: source });
        }
        prepare().catch(err => { if (active) onError(err.status ? err.message : "Choose another photo."); });
        return () => { active = false; if (source) URL.revokeObjectURL(source); };
    }, [photo, onError]);

    return <div className="camera-preview">
        <div className="camera-image" data-target={target}>
            {url && <img src={url} alt="Photo preview" style={{ filter: filterCSS(filter) }}
                onLoad={event => {
                    if (galleryPhoto) onThumbnail(thumbnail(event.currentTarget));
                    setLoaded(url);
                }}
                onError={() => onError("Could not open this photo. Try another JPEG or PNG.")}/>}
            {!ready && <span role="status">Preparing photo…</span>}
        </div>
        <div className="camera-destinations">
            {[[ImagePlus, "Post"], [CirclePlus, "Story"], [MessageCircle, "Chat"], [UsersRound, "Group"]].map(([Icon, name]) =>
                <button type="button" key={name} aria-pressed={target === name.toLowerCase()}
                    onClick={() => setTarget(name.toLowerCase())}><Icon/>{name}</button>)}
        </div>
        <div className="camera-tools">
            <button type="button" onClick={onRetake}><RotateCcw /> Retake</button>
            <button type="button" onClick={onGallery}><Images /> Gallery</button>
            <button type="button" className="story-primary" disabled={!ready} onClick={() => onChoose(target)}>Use <Check/></button>
        </div>
    </div>;
}

export default function CameraDialog({ groups, onGroup, storyMode, contacts, loading, error, onRetry, connected, onQueue, onClose }) {
    const camera = useRef(null), gallery = useRef(null);
    const live = Boolean(navigator.mediaDevices?.getUserMedia);
    const [step, setStep] = useState("camera");
    const [photo, setPhoto] = useState(null);
    const [mode, setMode] = useState(storyMode ? "story" : "post");
    const [filter, setFilter] = useState("Normal");
    const [tool, setTool] = useState("crop");
    const [initialSelection, setInitialSelection] = useState(null);
    const [galleryThumb, setGalleryThumb] = useState("");
    const [galleryPhoto, setGalleryPhoto] = useState(false);
    const [problem, setProblem] = useState("");
    const [peer, setPeer] = useState("");
    const [thread, setThread] = useState(null);
    const [checking, setChecking] = useState(false);
    const groupLookup = useRef(null);
    useEffect(() => () => groupLookup.current?.abort(), []);
    async function pickGroup(id) {
        groupLookup.current?.abort();
        const controller = new AbortController();
        groupLookup.current = controller;
        setProblem(""); setChecking(true);
        try {
            const group = await groupRequest("/" + id, "GET", null,
                AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]));
            if (group.role === "invited") throw new Error();
            if (!controller.signal.aborted) setThread({ id, name: group.name, membership: group.seatId || id });
        } catch {
            if (!controller.signal.aborted) setProblem("Couldn’t open this group. Check your connection and membership.");
        } finally {
            if (!controller.signal.aborted) setChecking(false);
        }
    }
    const recipient = contacts.find(person => person.userId === peer);

    const failed = useCallback(message => {
        setProblem(message);
        setPhoto(null);
        setStep("choose");
    }, []);
    function select(file, options = {}) {
        setInitialSelection(null);
        if (!file) return;
        if (!validPhoto(file)) return failed("Choose a JPEG or PNG up to 10 MB.");
        setProblem("");
        setPhoto(file);
        const initial = options.tool || "crop";
        setTool(initial);
        setFilter(options.filter || "Normal");
        setGalleryPhoto(!!options.gallery);
        setStep(initial === "crop" ? "preview" : mode === "chat" ? "editChat" : mode);
    }
    function pick(event) {
        const files = Array.from(event.target.files || []);
        event.target.value = "";
        if (files.length <= 1) select(files[0], { filter, gallery: event.target === gallery.current });
        else {
            setInitialSelection(files);
            setStep("camera");
        }
    }
    function chooseGallery() {
        gallery.current.click();
    }
    function retake() {
        if (live) {
            setProblem("");
            setPhoto(null);
            setStep("camera");
        } else camera.current.click();
    }
    function preview() {
        groupLookup.current?.abort();
        setTool("crop"); setChecking(false); setProblem(""); setPeer(""); setThread(null); setStep("preview");
    }

    if (step === "editChat") return <PhotoStudio initialPhoto={photo} kind="chat" initialTool={tool}
        initialFilter={filter} onClose={preview} onEdited={file => select(file)}/>;
    if (step === "group" && thread) return <SendPhotoDialog recipient={thread.name} file={photo} initialFilter={filter}
        connected={connected} onClose={() => setThread(null)} onQueue={blob => onGroup(thread, blob)}/>;
    if (step === "story") return <StoryComposer initialPhoto={photo} initialTool={tool} initialFilter={filter} onClose={preview} onQueued={onClose}/>;
    if (step === "post") return <PostComposer initialPhoto={photo} initialTool={tool} initialFilter={filter} onClose={preview} onQueued={onClose}/>;
    if (step === "chat" && recipient) return <SendPhotoDialog key={peer} peer={peer} recipient={recipient.username}
        file={photo} initialFilter={filter} connected={connected} onClose={() => setPeer("")} onQueue={blob => onQueue(peer, blob)}/>;

    return <PhotoDialog className="camera-dialog" label="Camera" title={step === "camera" && storyMode ? "Story" : titles[step]} closeLabel="Close camera"
        onBack={["chat", "group"].includes(step) ? preview : null} onDismiss={onClose}>
        <input ref={gallery} hidden type="file" multiple accept="image/jpeg,image/png" aria-label="Gallery photo" onChange={pick}/>
        <input ref={camera} hidden type="file" capture="environment" accept="image/*" aria-label="Camera photo" onChange={pick}/>
        {step === "camera" && <LiveCamera initialSelection={initialSelection} mode={mode} onMode={setMode} initialFilter={filter}
            onPhoto={select} galleryThumb={galleryThumb} onClose={onClose}/>}
        {step === "choose" && <div className="story-choice">
            <Camera size={44} aria-hidden="true"/>
            <h3>Choose a photo</h3>
            {problem && <p role="alert">{problem}</p>}
            <button className="story-primary" type="button" onClick={chooseGallery}><Images /> Choose from gallery</button>
            <button type="button" onClick={retake}><Camera /> Open camera</button>
            <small>JPEG or PNG · Up to 10 MB</small>
        </div>}
        {step === "preview" && <Preview photo={photo} onError={failed} onRetake={retake}
            onGallery={chooseGallery} onChoose={setStep} mode={mode} filter={filter}
            galleryPhoto={galleryPhoto} onThumbnail={setGalleryThumb}/>}
        {step === "chat" && <Recipients contacts={contacts} loading={loading} error={error} onRetry={onRetry} onSelect={setPeer}/>}
        {step === "group" && <>
            {problem && <p role="alert">{problem}</p>}
            <Recipients group contacts={groups.rows.filter(row => row.role !== "invited")
                .map(row => ({ username: row.name, userId: row.id }))}
                loading={checking || (groups.busy && !groups.rows.length)} error={groups.error}
                onRetry={groups.retry} onSelect={pickGroup}/>
        </>}
    </PhotoDialog>;
}
