# NH Share Studio

Hybrid peer-to-peer file sharing (WebRTC DataChannel). Files cloud par upload nahi hoti;
device se device direct stream hoti hain. Roman Urdu + English.

```
nh-share-studio/
├── frontend/   React + Vite PWA (Netlify par deploy)
├── server/     Node.js + Express + Socket.IO signaling (Render/Railway par deploy)
├── netlify.toml
└── render.yaml
```

## Local run

```bash
# 1. Signaling server
cd server
cp .env.example .env
npm install
npm start            # http://localhost:3000

# 2. Frontend (doosra terminal)
cd frontend
cp .env.example .env
npm install
npm run dev          # http://localhost:5173
```

Tests: `cd server && npm test` (signaling flow check karta hai).

## LAN / hotspot mode (internet ke bina)

```bash
cd frontend && npm run build          # VITE_SIGNALING_URL khali rakh kar
cd ../server && npm start             # server frontend/dist ko bhi serve karega
```

Laptop ka IP dekhein (`ipconfig` / `ifconfig`), dono phones par `http://LAPTOP-IP:3000` kholen.

## Security

- WebRTC DataChannel DTLS se encrypted hai (peer-to-peer).
- Server par koi file store nahi hoti; sirf pairing metadata (code, socket ids) memory mein rehta hai.
- Room transfer ke baad ya 15 minute inactivity par expire ho jata hai.
- Har chunk ka SHA-256 verify hota hai; poori file ka root hash receipt mein dikhta hai.

## Ads

`frontend/src/lib/ads.js` mein mock ad bus hai. Real ad network (AdSense / AdMob) isi interface par lagayein.
Interstitial sirf transfer complete hone ke baad dikhta hai.
