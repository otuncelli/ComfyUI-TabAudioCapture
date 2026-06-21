import os
import uuid
import av
import torch
import folder_paths
from server import PromptServer
from aiohttp import web


# ── Audio loader (identical to ComfyUI's built-in load() helper) ─────────────

def f32_pcm(wav: torch.Tensor) -> torch.Tensor:
    if wav.dtype.is_floating_point:
        return wav.float()
    elif wav.dtype == torch.int16:
        return wav.float() / (2 ** 15)
    elif wav.dtype == torch.int32:
        return wav.float() / (2 ** 31)
    raise ValueError(f"Unsupported dtype: {wav.dtype}")


def load_audio(filepath: str):
    with av.open(filepath) as container:
        if not container.streams.audio:
            raise ValueError("No audio stream found.")
        stream = container.streams.audio[0]
        sr = stream.codec_context.sample_rate
        n_ch = stream.channels
        frames = []
        for frame in container.decode(streams=stream.index):
            buf = torch.from_numpy(frame.to_ndarray())
            if buf.shape[0] != n_ch:
                buf = buf.view(-1, n_ch).t()
            frames.append(buf)
        if not frames:
            raise ValueError("No audio frames decoded.")
        wav = f32_pcm(torch.cat(frames, dim=1))
        return wav, sr


# ── Upload endpoint ───────────────────────────────────────────────────────────
# The browser POSTs the raw WebM/Opus blob here.
# We save it with a unique name so concurrent recordings don't collide.

@PromptServer.instance.routes.post("/tab_audio_capture/upload")
async def tab_audio_upload(request):
    try:
        reader = await request.multipart()
        field = await reader.next()
        if field is None or field.name != "audio":
            return web.json_response({"error": "Missing 'audio' field"}, status=400)

        raw = await field.read(decode=True)

        input_dir = folder_paths.get_input_directory()
        unique_id = uuid.uuid4().hex[:8]
        filename = f"tab_capture_{unique_id}.webm"
        filepath = os.path.join(input_dir, filename)

        with open(filepath, "wb") as f:
            f.write(raw)

        return web.json_response({"filename": filename})
    except Exception as e:
        return web.json_response({"error": str(e)}, status=500)


# ── Node ──────────────────────────────────────────────────────────────────────

class TabAudioCapture:
    """
    Captures audio from a browser tab (or screen/window) via Chrome's
    getDisplayMedia API. The node renders its own Record/Stop/Preview
    widget in the ComfyUI graph — no extra dependencies beyond PyAV,
    which is already bundled with ComfyUI.
    """

    CATEGORY = "audio"
    FUNCTION = "load"
    RETURN_TYPES = ("AUDIO",)
    RETURN_NAMES = ("audio",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                # Hidden string; the JS widget writes the uploaded filename here
                "captured_filename": ("STRING", {"default": ""}),
            }
        }

    @classmethod
    def IS_CHANGED(cls, captured_filename):
        return float("nan")  # always re-execute on queue

    def load(self, captured_filename: str):
        if not captured_filename:
            raise ValueError(
                "No recording found. Use the Record button in the node first, "
                "then queue the prompt."
            )
        filepath = folder_paths.get_annotated_filepath(captured_filename)
        if not os.path.exists(filepath):
            raise FileNotFoundError(f"Captured audio not found: {filepath}")

        wav, sr = load_audio(filepath)
        return ({"waveform": wav.unsqueeze(0), "sample_rate": sr},)


# ─────────────────────────────────────────────────────────────────────────────

NODE_CLASS_MAPPINGS = {"TabAudioCapture": TabAudioCapture}
NODE_DISPLAY_NAME_MAPPINGS = {"TabAudioCapture": "Tab Audio Capture 🎙️"}
