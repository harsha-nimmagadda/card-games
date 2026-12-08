# Notebook Games

The pen-and-paper games from the back of your class notebook, in one web app: Dots and Boxes, Tic-Tac-Toe,
Ultimate Tic-Tac-Toe, SOS, Hangman, Name-Place-Animal-Thing, Battleship, Paper Racing and Pen Fighters.

Play against bots (easy / normal / hard), pass and play on one device, or online with 2–6 friends peer-to-peer
(room code or invite link, with chat and voice). Installable as an app (PWA) and works offline after the first visit.

Built with Vite + TypeScript, Canvas 2D, Web Audio and PeerJS. See `PLAN.md` for the architecture and how to add a game.

## Run locally

```bash
npm install
npm run dev      # dev server (also on your LAN, for phones)
npm test         # unit tests (Vitest)
npm run build    # type-check + static build into dist/
```

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml`.
