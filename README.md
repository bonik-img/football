# Football Live Studio — সম্পূর্ণ বাংলা ডকুমেন্টেশন

## 1. Project Introduction (প্রজেক্ট পরিচিতি)
**Football Live Studio** হলো একটি Local PC-ভিত্তিক Professional Web-Based Live Streaming Studio Software। OBS বা PRISM-এর মতো আলাদা সফটওয়্যার ব্যবহার না করেই সরাসরি Browser Dashboard থেকে Football Match **16:9 Landscape** ফরম্যাটে Facebook-এ লাইভ স্ট্রিমিং এবং সম্পূর্ণ লাইভ প্রোডাকশন কন্ট্রোল করা যাবে।

## 2. Main Features (মূল ফিচারসমূহ)
- **16:9 Landscape** লাইভ আউটপুট (`1920 × 1080` Full HD এবং `1280 × 720` HD)
- ৬টি নির্দিষ্ট ক্যামেরা URL রুট: **`/cam1`**, **`/cam2`**, **`/cam3`**, **`/cam4`**, **`/cam5`**, **`/cam6`** (প্রতিটি স্লটের আলাদা আইসোলেটেড Session Token ও QR Code)
- কোনো অ্যাপ ছাড়াই Browser দিয়ে একাধিক **Smartphone Camera (WebRTC)** যুক্ত করার সুবিধা
- প্রতিটি ক্যামেরার আলাদা **AUTO / MANUAL Quality Control** (`480p`, `720p`, `1080p`, `24 / 30 / 60 FPS`, Bitrate) ও ফোনের হার্ডওয়্যার সাপোর্ট চেক
- প্রতিটি ক্যামেরার আলাদা **Color & Filter System** (Brightness, Contrast, Saturation, Temperature, Hue, Blur, Grayscale, Sharpness + Preset ও Custom Save)
- **Low CPU & Low GPU Architecture** — একক Final Compositing & Encoding Pipeline, Hardware Encoder Auto-Detect (`h264_nvenc`, `h264_qsv`, `h264_amf`, `h264_vaapi` + `libx264` fallback), low-res Dashboard Preview, idle FPS throttling, এবং neutral filter bypass
- **Low Resource Mode** — লাইভ আউটপুট রেজোলিউশন বা FPS পরিবর্তন না করেই প্রিভিউ রিসোর্স, অ্যানিমেশন ও ব্যাকগ্রাউন্ড পোলিং কমিয়ে রাখে (এবং Preview Pause/Resume বাটন)
- **Preview & Program Output** আলাদা 16:9 মনিটর এবং `TAKE` বাটনসহ Cut / Fade / Smooth Transition
- সিম্পল **Scoreboard (বাম পাশে)** এবং **Custom Transparent PNG Logo (ডান পাশে)**
- **L-Shape Advertisement System (16:9)** (Mouse Drag & Drop, Resize, Layout Library এবং L-Shape ↔ Full-Screen Smooth Transition)
- **Video Advertisement System** (MP4 / H.264 আপলোড, FFmpeg থাম্বনেইল, ফুল-স্ক্রিন প্লেব্যাক ও স্বয়ংক্রিয়ভাবে আগের Scene পুনরুদ্ধার)
- **Live Scrolling Ticker** (মাল্টিপল মেসেজ, কালার, ফন্ট, স্পিড, প্যাডিং, পজিশন ও ডিরেকশন)
- **Scene Manager** (Main Camera, L-Shape Ad, Full-Screen Ad, Video Ad এবং Custom Scene)
- **Facebook RTMPS Streaming Engine (FFmpeg)** — AES-256-GCM এনক্রিপ্টেড Stream Key স্টোরেজসহ
- **Audio Management** (PC Microphone, Phone Camera Audio, Volume Control, Live Level Meter)
- **Real Performance Monitor** (CPU %, RAM %, **GPU %** বাস্তব `nvidia-smi` প্রোব — না থাকলে `N/A`, Active Cameras, Encoder Status, Streaming FPS, Bitrate, Dropped Frames, Duration)

## 3. Technology Stack
- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS
- **Backend:** Node.js, Express, Socket.IO
- **Streaming & Processing:** FFmpeg & FFprobe (`child_process.spawn`, `shell: false`)
- **Camera Protocol:** WebRTC (STUN + Local LAN Signaling)
- **QR Code:** `qrcode`
- **File Uploads:** `multer` (strict MIME + extension validation)

## 4. Target Low-End PC Specifications ও Limitations (হার্ডওয়্যার ও সীমাবদ্ধতা)
- **Primary Target PC (Default Settings এই PC-এর জন্য টিউন করা):**
  - **OS:** Windows 10 / Windows 11 (64-bit)
  - **CPU:** Intel Core i3 (7th Generation)
  - **RAM:** 4GB
  - **GPU:** Integrated Intel HD Graphics (আলাদা GPU না থাকলে)
- **Default Low Resource Settings:**
  - Stream Resolution: **`1280 × 720` (HD 16:9)**, **`30 FPS`**, **`2800 kbps`**
  - Camera Preview: **`480p`**, **`15 FPS`** (`900 kbps`)
  - Background Preview: **Paused (OFF)** এবং **Low Resource Mode: ON**
  - Encoder: Runtime-verified **Intel Quick Sync (`h264_qsv`)** পাওয়া গেলে তা ব্যবহার করে, নতুবা **`libx264` (`-preset ultrafast -threads 2`)** CPU fallback-এ চলে
  - FFmpeg stdin buffer **2 MB** সীমায় বাঁধা, যাতে 4GB RAM PC-তে Memory Leak বা OOM ক্র্যাশ না হয়
- **Important Limitations (বাস্তব সীমাবদ্ধতা):**
  - 4GB RAM-এ Windows 10/11 এবং ব্রাউজার একসঙ্গে চালালে মেমোরি খুব সীমিত থাকে — অতিরিক্ত ব্রাউজার ট্যাব ও অপ্রয়োজনীয় অ্যাপ বন্ধ রাখুন।
  - **`720p 30 FPS`** হলো প্রধান লক্ষ্যমাত্রা; একাধিক **1080p ক্যামেরা** বা **60 FPS** একসঙ্গে চালানোর নিশ্চয়তা দেওয়া যায় না।
  - Studio শুধু `ffmpeg -encoders` তালিকা দেখে Intel Quick Sync কাজ করছে বলে দাবি করে না; **বাস্তব ১-ফ্রেম এনকোড প্রোব** পাস করলেই কেবল verified হিসেবে দেখায়।
  - `nvidia-smi` না থাকলে Intel/AMD iGPU-এর ক্ষেত্রে GPU Usage **`N/A`** দেখানো হয় (কখনোই ভুয়া মান দেখানো হয় না)।
  - বাস্তব **i3 7th Gen + 4GB RAM** Windows PC-তে প্রকৃত পারফরম্যান্স টেস্ট ছাড়া কম CPU/GPU ব্যবহারের নিশ্চয়তা দেওয়া সম্ভব নয়।
- **Recommended Network:** PC ও সব Phone একই 5GHz Wi-Fi নেটওয়ার্কে রাখুন। 720p-এর জন্য ন্যূনতম 4–5 Mbps upload speed প্রয়োজন।

## 5. Windows Setup & Hardware Encoding
1. Node.js (LTS v20/v22), FFmpeg এবং Git ইনস্টল করুন।
2. Windows Firewall-এ Node.js / Port `3000`-কে Private Network (Local Wi-Fi)-এ Allow করুন।
3. **Hardware Encoder যাচাই করতে** Terminal-এ চালান:
   ```bash
   ffmpeg -encoders | findstr "h264_nvenc h264_qsv h264_amf"
   ```
   Studio চালু হলে নিজে থেকেই উপলব্ধ Hardware Encoder শনাক্ত করে ব্যবহার করবে; না থাকলে নিরাপদে `libx264` CPU fallback-এ চলবে।

## 6. Installation & Environment Setup
```bash
npm install
cp .env.example .env
```
(Windows Command Prompt-এ: `copy .env.example .env`)

## 7. HTTPS Local Certificate Setup (ফোন ক্যামেরার জন্য অত্যন্ত গুরুত্বপূর্ণ)
মোবাইল ব্রাউজার (Chrome/Safari) শুধুমাত্র `HTTPS` বা `localhost`-এ ক্যামেরা পারমিশন (`getUserMedia`) দেয়। লোকাল Wi-Fi IP-তে `/cam1`–`/cam6` চালাতে নিচের কমান্ড চালান:
```bash
npm run setup:https
```
এরপর `.env` ফাইলে সেট করুন:
```env
ENABLE_LOCAL_HTTPS=true
```
প্রথমবার ফোনে লিংক খুললে "Your connection is not private" দেখালে **Advanced → Proceed to ...** সিলেক্ট করুন।

## 8. Running the App
একটি কমান্ডেই Backend এবং Frontend চালু করুন:
```bash
npm run dev
```
Production build ও start:
```bash
npm run build
npm start
```

## 9. Dedicated Camera URL Routing (`/cam1` – `/cam6`)
Dashboard-এর **Cameras** ট্যাবে ৬টি নির্দিষ্ট ক্যামেরা স্লট আছে:
- `/cam1`
- `/cam2`
- `/cam3`
- `/cam4`
- `/cam5`
- `/cam6`

প্রতিটি স্লটের নিজস্ব আলাদা **Session Token** থাকে। একটি স্লটের Token দিয়ে অন্য স্লটে সংযুক্ত হওয়া সার্ভার সাইড থেকে সম্পূর্ণ ব্লক করা থাকে। উদাহরণ:
```
https://LOCAL-IP:3000/cam1?token=YOUR_CAM1_TOKEN
```
প্রয়োজনে **Regenerate Token** বাটনে ক্লিক করে পুরোনো টোকেন বাতিল ও আগের সেশন ডিসকানেক্ট করতে পারবেন।

## 10. Low Resource Mode ও Performance Tips
- Top Bar অথবা Streaming Settings থেকে **Low Resource Mode** চালু করলে:
  - Preview canvas রেজোলিউশন ও FPS কমে যায় (`4 FPS`)
  - ডেকোরেটিভ লোগো/মর্ফ অ্যানিমেশন বন্ধ থাকে
  - ব্যাকগ্রাউন্ড সিস্টেম মেট্রিক্স ও অডিও মিটার পোলিং ধীর হয়
  - **Facebook Live-এর নির্বাচিত Output Resolution (`1920×1080` বা `1280×720`) এবং FPS কখনোই নিজে থেকে পরিবর্তিত হয় না।**
- Dashboard-এ **Pause Preview** বাটন দিয়ে সাময়িকভাবে Preview রেন্ডারিং সম্পূর্ণ বন্ধ করে CPU/GPU আরও বাঁচানো যায়।

## 11. Facebook Live Stream Key Setup
1. Facebook Live Producer থেকে **Stream Key** কপি করুন।
2. Studio-র **Streaming Settings** ট্যাবে গিয়ে পেস্ট করে **Save Settings** ক্লিক করুন।
3. Key সার্ভারে AES-256-GCM এনক্রিপ্টেড অবস্থায় সংরক্ষিত থাকে — কখনো `localStorage`, Log বা GitHub-এ প্রকাশ হয় না।

## 12. Security Instructions
- `.env`, `storage/`, `uploads/`, `*.key`, `*.crt` কখনো GitHub-এ Push করবেন না (এগুলো `.gitignore`-এ রয়েছে)।
- ম্যাচ শেষে Facebook Stream Key Clear করুন এবং প্রয়োজনে ক্যামেরা স্লটের Token Rotate করুন।

## 13. Troubleshooting & FAQ
- **FFmpeg Not Found:** Windows `Path`-এ `C:\ffmpeg\bin` যুক্ত করে Terminal রিস্টার্ট করুন।
- **Phone Camera Permission Blocked:** `HTTPS` চালু করুন (`npm run setup:https` ও `ENABLE_LOCAL_HTTPS=true`)।
- **GPU Usage `N/A` দেখাচ্ছে কেন?** Intel/AMD GPU বা `nvidia-smi` ছাড়া Linux কন্টেইনারে GPU utilization API পাওয়া যায় না, তাই ভুয়া মান না দেখিয়ে `N/A` দেখানো হয়।
- **Phone Screen Lock হলে কি ক্যামেরা চালু থাকবে?** না, মোবাইল ব্রাউজারের সীমাবদ্ধতার কারণে স্ক্রিন লক হলে ক্যামেরা বন্ধ হয়ে যেতে পারে। লাইভ চলাকালীন পেজটি খোলা রাখুন এবং ফোন চার্জারে যুক্ত রাখুন।
- **Real-world Verification Note:** UI, API, 16:9 Canvas Compositor, `/cam1`–`/cam6` টোকেন আইসোলেশন ও FFmpeg capability লোকালি যাচাই করা সম্ভব। প্রকৃত ফোন WebRTC স্ট্রিম, Windows Hardware GPU (`NVENC/QSV/AMF`) পারফরম্যান্স ও Facebook RTMPS লাইভ ব্রডকাস্ট আপনার নিজস্ব PC, একই Wi-Fi-তে Physical Smartphone ও বাস্তব Facebook Stream Key দিয়ে টেস্ট করতে হবে।

## 14. GitHub-এ Push করার ধাপ
```bash
git status
git add .
git commit -m "Update Football Live Studio to 16:9 with /cam1-/cam6 and Low Resource Mode"
git push
```
*(Push করার আগে নিশ্চিত করুন `.env`, `storage/studio-state.json`, `storage/certs/` এবং `uploads/` ফাইলগুলো `git status`-এ আসছে না।)*
