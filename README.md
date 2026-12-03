# CO-DRIVER — 3D Rally Duo

A lightweight, zero-build, mobile-friendly **3D asymmetric co-op rally game** built for a couple:
- **Driver** gets only the steering wheel, pedals, and a minimal speedo — **no mini-map and no pace notes**.
- **Navigator (Co-Driver)** rides in the **3D passenger seat** with a live scrolling **Pace-Note Roadbook**, local stage mini-map, **live WebRTC P2P voice chat**, and **interactive cockpit controls** (**Wipers**, **Headlights**, **Caution / Brake / Flat Out** alerts, and **Tow Car** reset).
- **Procedural Stages**: Enter any shared seed (e.g., `PINE-101`, `MESA-204`, `SNOW-777`, or your own word) across 3 biomes (**Pine Ridge**, **Red Mesa**, **Glacier Pass**) and 4 weather modes (**Clear**, **Fog**, **Rain & Mud**, **Night**). Both phones generate the exact same 3D road and pace notes deterministically.

## Run Locally

No Node or build step required! Serve this folder with any static web server:

```bash
# Built-in macOS Ruby server
ruby -run -e httpd . -p 8080

# Or Python 3
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome/Safari.
**Tip to test both seats on one computer:** Open `http://localhost:8080` in Tab 1 as **Driver**, copy the invite link, and open it in Tab 2 as **Navigator**.

## Free \$0/month Deployment (Required for Mobile Voice Chat)

Mobile browsers require **HTTPS** to access the microphone (`getUserMedia`) for WebRTC voice chat. Because this app is 100% static with P2P WebRTC (PeerJS), you can host it free forever with zero backend:

- **Netlify Drop**: Drag and drop this folder onto [app.netlify.com/drop](https://app.netlify.com/drop) — instant free HTTPS link in 15 seconds.
- **Cloudflare Pages**: Connect a GitHub repo or upload this folder directly (no build command, output dir `/`).
- **GitHub Pages**: Push this folder to a repo and enable Pages from the `main` branch.

## Pro Studio Neural Voice Clips (Optional 1-Command Free Upgrade)

Solo Driver mode stitches pre-recorded audio clips (`assets/voice/en/` and `assets/voice/es/`) gaplessly via Web Audio — identical to how *DiRT Rally* and *WRC* work, with zero latency on Mac, Android, and iPhone.

A fast local `.m4a` clip pack is included out of the box. To upgrade to **studio-quality Mexican Spanish (`es-MX-JorgeNeural`) & UK rally English (`en-GB-RyanNeural`)** completely free (no API key needed), run once in your terminal:

```bash
pip3 install edge-tts
python3 scripts/generate_pro_voices.py
```

The game automatically prefers the pro `.mp3` clips whenever they exist in `assets/voice/` — just upload the whole folder to Netlify Drop / Cloudflare Pages / GitHub Pages and both phones get pro neural voices at \$0/month!

## Controls

- **Mobile (Driver)**: Left thumb `◀ / ▶` steering, right thumb `GAS` / `BRAKE` / `DRIFT` (multi-touch supported).
- **Desktop (Driver)**: `WASD` or Arrow keys to drive, `Space` for Drift/Handbrake, `C` to switch camera (`Cockpit` / `Hood` / `Chase`), `R` to reset to road. (In Solo Practice, `V` toggles wipers and `L` cycles headlights.)
- **Navigator**: Tap switches on the Co-Driver Deck (`Wipers`, `Lights`, `Caution!`, `Brake!`, `Flat Out!`, `Tow Car`) and read the pace notes aloud over voice chat!
