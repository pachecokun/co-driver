#!/usr/bin/env python3
"""
Generates urgent, high-energy WRC rally co-driver neural MP3 clips for FREE (no API key!)
using Microsoft Edge Neural TTS (`edge-tts`):
  - Mexican Spanish: es-MX-JorgeNeural
  - British Rally English: en-GB-RyanNeural

Applies two-tier vocal urgency (raised focused pitch for standard notes, shouted/exclamatory
pitch + brisk pace for hazards, hairpins, tight corners, cautions, and don't-cut calls) so
they sound like a live co-driver projecting over a roaring rally engine!
"""

import asyncio
import json
from pathlib import Path

try:
    import edge_tts
except ImportError:
    raise SystemExit("Please install edge-tts first:\n  pip3 install edge-tts")

ROOT = Path(__file__).resolve().parent.parent
VOCAB_PATH = ROOT / "assets/voice/vocab.json"

VOICE_CONFIG = {
    "en": {"voice": "en-GB-RyanNeural"},
    "es": {"voice": "es-MX-JorgeNeural"},
}

# High-urgency tokens get higher vocal projection (mildly shouted rally delivery!)
URGENT_TOKENS = {
    "caution", "L1", "R1", "L2", "R2", "LSQ", "RSQ", "LHP", "RHP",
    "tightens", "dont_cut", "unseen", "deceptive", "adverse_camber",
    "jump", "bridge", "splash", "narrows", "finish", "surf_ice", "surf_mud",
}


def format_urgent_text(lang: str, key: str, text: str) -> str:
    # Standalone Spanish "y" gets read as "i griega" by TTS; "i" gives the exact conjunction sound /i/!
    if lang == "es" and key == "into":
        return "i"
    clean = text.strip().rstrip(".!?")
    if key in URGENT_TOKENS:
        return f"¡{clean}!" if lang == "es" else f"{clean}!"
    # Slight exclamatory lift on turns & distances so the voice projects instead of trailing off calmly
    if key.startswith(("L", "R", "d", "surf_")):
        return f"{clean}!"
    return clean


async def generate_lang(lang: str, entries: dict[str, str], voice: str):
    out_dir = ROOT / "assets/voice" / lang
    out_dir.mkdir(parents=True, exist_ok=True)
    for key, text in entries.items():
        is_urgent = key in URGENT_TOKENS
        spoken = format_urgent_text(lang, key, text)
        rate = "+15%" if is_urgent else "+11%"
        pitch = "+14Hz" if is_urgent else "+9Hz"
        volume = "+25%" if is_urgent else "+12%"

        out_mp3 = out_dir / f"{key}.mp3"
        comm = edge_tts.Communicate(
            text=spoken,
            voice=voice,
            rate=rate,
            pitch=pitch,
            volume=volume,
        )
        await comm.save(str(out_mp3))
    print(f"Generated {len(entries)} urgent rally {lang.upper()} clips ({voice}) -> {out_dir}")


async def main():
    vocab = json.loads(VOCAB_PATH.read_text(encoding="utf-8"))
    for lang, cfg in VOICE_CONFIG.items():
        await generate_lang(lang, vocab[lang], cfg["voice"])
    print("Done! Refresh the game to hear the urgent WRC intercom co-driver voices.")


if __name__ == "__main__":
    asyncio.run(main())
