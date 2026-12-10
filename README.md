# Patrick vs Peter — Neon Arena

A self-contained 2D auto-battle arena built with HTML, CSS, and vanilla JavaScript.
Two characters bounce around a neon square, swing their weapons automatically, and
race to land ten 10-damage hits. No build step, backend, or database required.

## Run it

Open `index.html` directly, or serve the folder locally:

```powershell
python -m http.server 8000
```

Then visit `http://localhost:8000`.

## Controls

- **Start Battle** — begins a round and unlocks sound
- **Pause / Resume** — freezes and resumes the match
- **Restart** — starts a fully re-randomized round at any time
- **Home** — stops the match and returns to the start screen

## Customize

- Replace `assets/patrick.jpg` and `assets/peter.jpg` with your own images. Square
  images work best because they are center-cropped into circles.
- Each round randomizes starting positions and movement directions.
- Movement and weapon speeds are constant. A fighter gets a short speed burst
  after landing a hit, then eases back to normal speed.
- Sounds load from the `sesler/` folder:
  - Peter lands a slap → `slap - Peter.MP3`
  - Patrick lands a sword hit → `sword - patrick.MP3`
  - Peter gets hit → `ohh - Peter.MP3`
  - Patrick gets hit → `aii aii - Patrick.MP3`
- The battle theme is `background_song_quiet.mp3`, a 15%-volume copy of
  `background_song.mp3`. The quieter file lets phones use plain HTML audio, where
  media-element volume is sometimes ignored. It loops, ducks under each hit, pauses
  with the match, and fades out when the round ends. Edit the `MUSIC` settings next
  to `SOUND_FILES` in `game.js` for its level and ducking.
- To use a different song, export a quiet copy at about 15% volume
  (`ffmpeg -af volume=0.15`) and save it as `sesler/background_song_quiet.mp3`.
- Each hit plays both the attack sound and the victim’s reaction sound. To swap a
  clip, update the `SOUND_FILES` map near the top of `game.js`.
- The arena, characters, weapons, particles, and confetti are rendered on a single
  `<canvas>`; the health bars and menus are regular HTML/CSS.

## Deploy on Vercel

1. Push this folder to a GitHub repository.
2. In Vercel, choose **Add New → Project** and import that repository.
3. Keep the framework preset on **Other**, leave the build command empty, and use
   the repository root as the output directory.
4. Deploy. No environment variables or build step are needed.

The game uses only relative paths, so it also works on preview deployments and
custom domains.

## Deploy on GitHub Pages

1. Push this folder to a GitHub repository.
2. Open **Settings → Pages**.
3. Choose **Deploy from a branch**, then select your main branch and the repository root.
4. Save and wait for the Pages URL to appear.

The game uses only relative paths, so it works from a project subpath such as
`https://username.github.io/repository/`.
