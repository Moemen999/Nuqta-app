# Backgrounds only (no text, no UI, no phone) — ComfyUI API. The app UI is always a real screenshot placed on top.
import json, sys, time, urllib.request
URL = "http://127.0.0.1:8188"
NEG = "text, letters, words, numbers, watermark, logo, phone, smartphone, screen, user interface, person, face, hands, blurry, low quality"
PROMPTS = {
  "bg_lapis": "abstract background, deep lapis lazuli blue gradient with subtle fine gold dust particles and soft golden bokeh, elegant minimal, empty center, premium product backdrop, studio lighting",
  "bg_gold":  "abstract background, warm dark navy to burnished gold gradient, soft geometric ancient egyptian pattern very faint in corners, empty center, luxury minimal backdrop, cinematic light",
  "bg_sand":  "abstract background, dark night blue sky fading to warm desert sand glow at bottom, faint gold stars, minimal, empty center, premium backdrop, soft light",
}
def wf(text, seed, prefix):
    return {"prompt": {
     "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "DreamShaperXL_Lightning-SFW.safetensors"}},
     "2": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["1", 1], "text": text}},
     "3": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["1", 1], "text": NEG}},
     "4": {"class_type": "EmptyLatentImage", "inputs": {"width": 832, "height": 1216, "batch_size": 1}},
     "5": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "positive": ["2", 0], "negative": ["3", 0], "latent_image": ["4", 0], "seed": seed, "steps": 6, "cfg": 2.0, "sampler_name": "dpmpp_sde", "scheduler": "karras", "denoise": 1.0}},
     "6": {"class_type": "VAEDecode", "inputs": {"samples": ["5", 0], "vae": ["1", 2]}},
     "7": {"class_type": "SaveImage", "inputs": {"images": ["6", 0], "filename_prefix": prefix}}}}
for name, text in PROMPTS.items():
    for seed in (11, 23):
        body = json.dumps(wf(text, seed, f"nuqta_{name}_{seed}")).encode()
        r = urllib.request.urlopen(urllib.request.Request(URL + "/prompt", body, {"Content-Type": "application/json"}))
        print(name, seed, json.loads(r.read())["prompt_id"])
