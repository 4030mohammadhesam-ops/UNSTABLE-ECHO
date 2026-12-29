# UNSTABLE // ECHO

**A fan-made Unstable SMP-inspired interactive experience by HM_KING.**

Explore the factions, discover character profiles, complete the 45-question gameplay-style quiz, and enter the War Room.

## Features

- Responsive interface for desktop and mobile.
- Four selectable languages: Persian, English, Japanese, and Korean.
- 45 scenario-based quiz questions with automatic progression and a results screen.
- Character profiles and faction information for End, Overworld, and Nether.
- Optional gameplay-video review through a local AI backend.
- War Room matchup estimates with cautious ranges and explicit evidence limits.
- Quiz-only results work without the video-analysis model.
- Faction artwork and supporting assets included in the project.

## Run on Windows

1. Install **Node.js 18 or newer**.
2. Extract the project folder.
3. Double-click `START-HM-KING.bat`.
4. The launcher installs backend dependencies if needed and starts the local server.
5. Open `http://127.0.0.1:8787` in your browser.

Or run manually:

```powershell
cd backend
npm install
npm start
```

## Optional local video analysis

Video analysis requires Ollama running locally and the `qwen2.5vl:3b` model:

```powershell
ollama pull qwen2.5vl:3b
```

The backend samples up to eight frames from a selected video. This is a sparse review, not continuous frame-by-frame analysis. Video is processed by the local backend; it is not sent to a cloud AI service by this project.

## GitHub Pages

The static interface can be hosted on GitHub Pages, but the Node.js video-analysis backend cannot run there. Video analysis requires the backend on a computer or separately hosted server.

## Important notes

- The three 20-member faction groups are a fan-made structure, not an official published roster.
- Wemmbu, FlameFrags, and MineTech are represented as independent players in the project's provisional model.
- Matchup ranges are cautious estimates from limited quiz/video evidence, not official ratings or guaranteed outcomes.
- This is an unofficial fan-made project and is not affiliated with the creators of Unstable SMP.

**Created by HM_KING.**
