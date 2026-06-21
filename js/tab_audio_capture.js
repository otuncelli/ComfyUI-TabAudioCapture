/**
 * Tab Audio Capture — ComfyUI frontend extension
 *
 * Builds a self-contained DOM widget with Record / Stop / Preview.
 * Uses getDisplayMedia() so Chrome shows the tab-picker with "Share tab audio".
 */

import { app } from "../../scripts/app.js";

const NODE_NAME  = "TabAudioCapture";
const UPLOAD_URL = "/tab_audio_capture/upload";

// ── helpers ───────────────────────────────────────────────────────────────────

function fmt(s) {
    return `${String(Math.floor(s / 60)).padStart(2,"0")}:${String(s % 60).padStart(2,"0")}`;
}

async function uploadBlob(blob) {
    const fd = new FormData();
    fd.append("audio", blob, "tab_capture.webm");
    const res = await fetch(UPLOAD_URL, { method: "POST", body: fd });
    if (!res.ok) throw new Error(((await res.json().catch(()=>({}))).error) ?? res.statusText);
    return (await res.json()).filename;
}

// ── extension ─────────────────────────────────────────────────────────────────

app.registerExtension({
    name: "TabAudioCapture.Widget",

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_NAME) return;

        const origCreated = nodeType.prototype.onNodeCreated;

        nodeType.prototype.onNodeCreated = function () {
            origCreated?.apply(this, arguments);
            const node = this;

            // Hide the internal string widget — users don't need to see it
            const fileWidget = node.widgets?.find(w => w.name === "captured_filename");
            if (fileWidget) {
                // Make it invisible without breaking the data flow
                fileWidget.computeSize = () => [0, -4];
                fileWidget.type = "hidden_string";
            }

            // ── build DOM ───────────────────────────────────────────────────
            const el = document.createElement("div");
            el.style.cssText = [
                "font-family:sans-serif",
                "font-size:12px",
                "color:#ccc",
                "display:flex",
                "flex-direction:column",
                "gap:5px",
                "padding:6px 4px",
                "box-sizing:border-box",
                "width:100%",
            ].join(";");

            // status
            const statusEl = document.createElement("div");
            statusEl.style.cssText = [
                "background:#181828",
                "border:1px solid #333",
                "border-radius:4px",
                "padding:3px 7px",
                "font-size:11px",
                "color:#888",
                "min-height:18px",
                "white-space:nowrap",
                "overflow:hidden",
                "text-overflow:ellipsis",
            ].join(";");
            statusEl.textContent = "Ready — click Record to capture tab audio";

            // timer
            const timerEl = document.createElement("div");
            timerEl.style.cssText = [
                "font-size:20px",
                "font-weight:bold",
                "letter-spacing:3px",
                "text-align:center",
                "color:#fff",
                "display:none",
            ].join(";");
            timerEl.textContent = "00:00";

            // buttons row
            const row = document.createElement("div");
            row.style.cssText = "display:flex;gap:5px;";

            const recBtn = document.createElement("button");
            recBtn.textContent = "⏺ Record";
            recBtn.style.cssText = [
                "flex:1","padding:7px","border:none","border-radius:4px",
                "background:#aa2222","color:#fff","cursor:pointer",
                "font-size:12px","font-weight:bold",
            ].join(";");

            const stopBtn = document.createElement("button");
            stopBtn.textContent = "⏹ Stop";
            stopBtn.disabled = true;
            stopBtn.style.cssText = [
                "flex:1","padding:7px","border:none","border-radius:4px",
                "background:#444","color:#777","cursor:not-allowed",
                "font-size:12px",
            ].join(";");

            row.append(recBtn, stopBtn);

            // audio preview
            const audioEl = document.createElement("audio");
            audioEl.controls = true;
            audioEl.style.cssText = "width:100%;display:none;margin-top:2px;";

            el.append(statusEl, timerEl, row, audioEl);

            // ── state ───────────────────────────────────────────────────────
            let recorder = null;
            let chunks   = [];
            let iv       = null;
            let elapsed  = 0;

            const setStatus = (msg, col = "#888") => {
                statusEl.textContent = msg;
                statusEl.style.color = col;
            };

            const setRec = (on) => {
                recBtn.disabled = on;
                recBtn.style.background  = on ? "#444" : "#aa2222";
                recBtn.style.cursor      = on ? "not-allowed" : "pointer";
                stopBtn.disabled = !on;
                stopBtn.style.background = on ? "#883333" : "#444";
                stopBtn.style.color      = on ? "#fff" : "#777";
                stopBtn.style.cursor     = on ? "pointer" : "not-allowed";
                timerEl.style.display    = on ? "block" : "none";
                if (on) { elapsed = 0; timerEl.textContent = "00:00"; }
            };

            // ── record ──────────────────────────────────────────────────────
            recBtn.addEventListener("click", async () => {
                setStatus("Opening tab/screen picker…", "#f0c040");

                let stream;
                try {
                    stream = await navigator.mediaDevices.getDisplayMedia({
                        video: { width: 1, height: 1, frameRate: 1 },
                        audio: {
                            echoCancellation: false,
                            noiseSuppression: false,
                            autoGainControl:  false,
                        },
                        selfBrowserSurface: "exclude",
                        surfaceSwitching:   "exclude",
                        systemAudio:        "include",
                    });
                } catch(err) {
                    setStatus(
                        err.name === "NotAllowedError"
                            ? "Cancelled — nothing selected."
                            : `Error: ${err.message}`,
                        "#f05050"
                    );
                    return;
                }

                stream.getVideoTracks().forEach(t => t.stop());
                const audioTracks = stream.getAudioTracks();

                if (!audioTracks.length) {
                    stream.getTracks().forEach(t => t.stop());
                    setStatus('⚠ No audio — tick "Share tab audio" in the picker!', "#f05050");
                    return;
                }

                const audioStream = new MediaStream(audioTracks);
                const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
                    ? "audio/webm;codecs=opus" : "audio/webm";

                chunks  = [];
                recorder = new MediaRecorder(audioStream, { mimeType: mime });
                recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };

                recorder.onstop = async () => {
                    clearInterval(iv);
                    setRec(false);
                    setStatus("Uploading…", "#f0c040");

                    const blob = new Blob(chunks, { type: mime });
                    audioEl.src = URL.createObjectURL(blob);
                    audioEl.style.display = "block";

                    try {
                        const filename = await uploadBlob(blob);
                        if (fileWidget) fileWidget.value = filename;
                        setStatus(`✅ Ready (${fmt(elapsed)}) — queue to use`, "#50e050");
                    } catch(err) {
                        setStatus(`❌ Upload failed: ${err.message}`, "#f05050");
                    }

                    audioTracks.forEach(t => t.stop());
                    recorder = null;
                };

                // native "Stop sharing" bar also stops recording
                audioTracks[0].onended = () => { if (recorder) stopBtn.click(); };

                recorder.start(500);
                setRec(true);
                iv = setInterval(() => { elapsed++; timerEl.textContent = fmt(elapsed); }, 1000);
                setStatus(`🔴 Recording: ${audioTracks[0].label || "tab audio"}`, "#f05050");
            });

            // ── stop ────────────────────────────────────────────────────────
            stopBtn.addEventListener("click", () => {
                if (recorder && recorder.state !== "inactive") recorder.stop();
            });

            // ── register DOM widget ─────────────────────────────────────────
            // getMinHeight is critical — without it the widget has 0 height
            node.addDOMWidget("tab_capture_ui", "TAB_CAPTURE_UI", el, {
                getMinHeight: () => 110,   // enough for status + buttons
                hideOnZoom:   false,
            });

            // Force node to recalculate its size now that the widget exists
            requestAnimationFrame(() => {
                node.setSize([Math.max(node.size[0], 280), node.computeSize()[1]]);
                node.graph?.setDirtyCanvas(true, true);
            });
        };
    },
});
