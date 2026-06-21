# ComfyUI Tab Audio Capture 🎙️

A custom node that captures audio from **any browser tab, window, or screen**
using Chrome's `getDisplayMedia` API.

Looks and behaves **identically to the built-in `Record Audio` node** — same
red record button, same audio preview player, same `AUDIO` output tensor.
The only difference is that instead of opening a microphone, clicking Record
opens Chrome's tab picker where you can select a tab and tick **"Share tab audio"**.

---

## Why this exists

The built-in `Record Audio` node uses `getUserMedia` (microphone input).
Chrome deliberately prevents `getUserMedia` from accessing loopback/system audio
or audio from other tabs, even if Stereo Mix is set as default. This node
uses `getDisplayMedia` instead, which is the only browser API that can capture
tab audio — it's the same API used by screen-recorders and video-call tools.

---

## Installation

Copy the folder into `ComfyUI/custom_nodes/` and restart ComfyUI:

```bash
cp -r ComfyUI_TabAudioCapture ComfyUI/custom_nodes/
```

**No extra dependencies** — uses only `av` (PyAV), which is already bundled
with ComfyUI core.

---

## How to use

1. Add the **"Tab Audio Capture 🎙️"** node (under the `audio` category)
2. Connect its `AUDIO` output to any node (e.g. `Preview Audio`, a transcription node…)
3. Click the **Record button** on the node
4. Chrome's picker dialog opens — select the **"Chrome Tab"** tab pane
5. Pick the tab playing audio and tick the **"Share tab audio"** checkbox
6. Click **Share** — recording starts
7. Click the button again (or click Chrome's "Stop sharing") to stop
8. The built-in audio preview player appears in the node
9. Queue your workflow — the node outputs a standard `AUDIO` tensor

---

## Notes

- **Chrome only** for tab audio. Firefox supports screen audio but not
  per-tab audio via `getDisplayMedia`.
- The **"Share tab audio"** checkbox only appears when you pick the
  **Chrome Tab** pane — not Window or Entire Screen.
- ComfyUI must be on `http://localhost` or `https://` — `getDisplayMedia`
  is blocked on non-secure origins.
- If you select a tab but forget to tick "Share tab audio", the node will
  show an error: *"No audio track captured. Did you tick 'Share tab audio'?"*

---

## File structure

```
ComfyUI_TabAudioCapture/
├── __init__.py              — registers node + JS directory
├── tab_audio_capture.py     — Python node (uses PyAV, same as ComfyUI core)
└── js/
    └── tab_audio_capture.js — patches getUserMedia → getDisplayMedia for this node
```
