# UNSTABLE // ECHO

**A fan-made Unstable SMP-inspired interactive experience by HM_KING.**

Explore the factions, discover character profiles, complete the 45-question gameplay-style quiz, and enter the War Room.

## Features

- Responsive interface for desktop and mobile.
- Embedded Rift Explorer puzzle expedition with three sectors, touch controls and a browser-local best-time record.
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
4. The launcher installs the server dependencies if needed and starts the local server.
5. Open `http://127.0.0.1:8787` in your browser.

You can also run the backend manually:

```powershell
npm install
npm start
```

## Optional local video analysis

Video analysis is optional. It requires:

- Ollama running locally
- The `qwen2.5vl:3b` model (`ollama pull qwen2.5vl:3b`)
- Backend dependencies installed with `npm install`

The backend samples up to eight frames from the selected video. This is a sparse review, not continuous frame-by-frame analysis. Uploaded video is processed by the local backend; the project does not send it to a cloud AI service.

## GitHub Pages note

The static interface can be hosted on GitHub Pages, but the local video-analysis backend cannot run on GitHub Pages. For video analysis, run the Node.js backend on a computer or a separately hosted server. The quiz-only experience is designed to work in the browser.

## Project structure

```text
UNSTABLE-ECHO-HM-KING-v3.5/
├── index.html
├── START-HM-KING.bat
├── README.md
├── README-FA.md
├── assets/
│   └── teams/
└── backend/
    ├── package.json
    └── server.js
```

## Important notes

- The three 20-member faction groups are a fan-made structure for this project, not an official published roster.
- Wemmbu, FlameFrags, and MineTech are represented as independent players in the project's provisional model.
- Matchup ranges are cautious estimates generated from limited quiz/video evidence, not official ratings or guaranteed outcomes.
- This is an unofficial fan-made project and is not affiliated with the creators of Unstable SMP.

**Created by HM_KING.**


## ECHO AI chat backend

The ECHO AI page is a static frontend. Its chat API is provided by the Node.js server in the project root. To host it, deploy this repository as a Node web service using `npm install` and `npm start`. Configure `CHAT_API_URL`, `CHAT_API_KEY`, and `CHAT_MODEL` as private environment variables in the hosting dashboard. Never commit a real API key. After deployment, set `window.ECHO_API_BASE` in `echo-ai.html` to the HTTPS URL of the deployed backend. Until both the model provider and backend URL are configured, live chat remains unavailable.
