(() => {
  "use strict";

  // ── Constants and helpers ────────────────────────────────────────────────

  const TAU = Math.PI * 2;
  const SETTINGS = Object.freeze({
    maxHp: 100,
    damage: 10,
    hitCooldown: 0.43,
    moveSpeed: 0.48,
    boostMultiplier: 1.4,
    boostDuration: 0.75,
    weaponSpeed: 5.9,
    fixedStep: 1 / 120,
    minArena: 170,
  });

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const random = (min, max) => min + Math.random() * (max - min);
  const normalizeAngle = (angle) => {
    const wrapped = angle % TAU;
    return wrapped < 0 ? wrapped + TAU : wrapped;
  };

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const dom = {
    hud: document.getElementById("hud"),
    startScreen: document.getElementById("startScreen"),
    startBtn: document.getElementById("startBtn"),
    resultScreen: document.getElementById("resultScreen"),
    resultCard: document.getElementById("resultCard"),
    winnerName: document.getElementById("winnerName"),
    restartBtn: document.getElementById("restartBtn"),
    resultHomeBtn: document.getElementById("resultHomeBtn"),
    pauseScreen: document.getElementById("pauseScreen"),
    resumeBtn: document.getElementById("resumeBtn"),
    pauseRestartBtn: document.getElementById("pauseRestartBtn"),
    pauseHomeBtn: document.getElementById("pauseHomeBtn"),
    matchControls: document.getElementById("matchControls"),
    pauseBtn: document.getElementById("pauseBtn"),
    controlRestartBtn: document.getElementById("controlRestartBtn"),
    homeBtn: document.getElementById("homeBtn"),
    announcer: document.getElementById("announcer"),
    patrickPortrait: document.getElementById("patrickPortrait"),
    peterPortrait: document.getElementById("peterPortrait"),
  };

  if (!ctx) {
    dom.startBtn.textContent = "Canvas is not supported";
    dom.startBtn.disabled = true;
    return;
  }

  const motionQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false, addEventListener: null };

  let reduceMotion = motionQuery.matches;
  if (motionQuery.addEventListener) {
    motionQuery.addEventListener("change", (event) => {
      reduceMotion = event.matches;
    });
  }

  // ── Character definitions ────────────────────────────────────────────────

  const FIGHTER_DEFS = {
    patrick: {
      id: "patrick",
      name: "Patrick",
      weapon: "sword",
      color: "#ff69b8",
      soft: "#ffd4ea",
      rgb: "255, 105, 184",
      imageSources: ["assets/patrick.jpg"],
      hudImage: dom.patrickPortrait,
    },
    peter: {
      id: "peter",
      name: "Peter Griffin",
      shortName: "Peter",
      weapon: "slap",
      color: "#ffdc4f",
      soft: "#fff4b4",
      rgb: "255, 220, 79",
      imageSources: ["assets/peter.jpg"],
      hudImage: dom.peterPortrait,
    },
  };

  const healthRefs = {
    patrick: {
      card: document.querySelector(".fighter--patrick"),
      hp: document.getElementById("patrickHp"),
      bar: document.getElementById("patrickBar"),
      track: document.getElementById("patrickTrack"),
    },
    peter: {
      card: document.querySelector(".fighter--peter"),
      hp: document.getElementById("peterHp"),
      bar: document.getElementById("peterBar"),
      track: document.getElementById("peterTrack"),
    },
  };

  const art = {
    patrick: { element: null, loaded: false, failed: false },
    peter: { element: null, loaded: false, failed: false },
  };

  // ── Audio ────────────────────────────────────────────────────────────────

  const SOUND_FILES = Object.freeze({
    slap: { src: "./sesler/slap - Peter.MP3", volume: 0.55, poolSize: 3 },
    sword: { src: "./sesler/sword - patrick.MP3", volume: 0.7, poolSize: 3 },
    peterHurt: { src: "./sesler/ohh - Peter.MP3", volume: 0.6, poolSize: 3 },
    patrickHurt: {
      src: "./sesler/aii aii - Patrick.MP3",
      volume: 0.95,
      poolSize: 3,
    },
  });

  // Keep the song present but underneath the fight. It also dips briefly on
  // every hit so slaps, sword clashes, and reactions always cut through.
  const MUSIC = Object.freeze({
    src: "./sesler/background_song.mp3",
    volume: 0.15,
    duckVolume: 0.065,
    duckHold: 150,
    duckRecover: 320,
    fadeIn: 850,
    fadeOut: 420,
  });

  class SoundEngine {
    constructor() {
      this.supported = typeof window.Audio === "function";
      this.pools = {};
      this.cursors = {};
      this.unlocked = false;
      this.music = null;
      this.musicContext = null;
      this.musicGain = null;
      this.musicGainFailed = false;
      this.musicStopTimer = null;
      this.musicDuckTimer = null;
      this.musicWanted = false;
      this.preload();
    }

    preload() {
      if (!this.supported || Object.keys(this.pools).length) return;

      Object.entries(SOUND_FILES).forEach(([key, def]) => {
        this.pools[key] = [];
        this.cursors[key] = 0;

        for (let i = 0; i < def.poolSize; i += 1) {
          const audio = new Audio();
          audio.preload = "auto";
          audio.volume = def.volume;
          audio.src = def.src;
          this.pools[key].push(audio);
        }
      });

      if (!this.music) {
        const music = new Audio();
        music.preload = "auto";
        music.loop = true;
        music.volume = 1;
        music.src = MUSIC.src;
        this.music = music;
      }
    }

    unlock() {
      this.preload();
      if (!this.supported || this.unlocked) return;
      this.unlocked = true;

      // Prime every clip inside the first user gesture so later playback
      // stays allowed on mobile browsers. The priming pass is silent.
      Object.values(this.pools).forEach((pool) => {
        pool.forEach((audio) => {
          audio.muted = true;
          const attempt = audio.play();

          const reset = () => {
            audio.pause();
            try {
              audio.currentTime = 0;
            } catch {
              // Seeking before metadata is ready is harmless here.
            }
            audio.muted = false;
          };

          if (attempt && typeof attempt.then === "function") {
            attempt.then(reset).catch(() => {
              audio.muted = false;
            });
          } else {
            reset();
          }
        });
      });
    }

    play(key) {
      this.preload();
      const pool = this.pools[key];
      if (!pool || !pool.length) return;

      const cursor = this.cursors[key] || 0;
      const audio = pool[cursor % pool.length];
      this.cursors[key] = (cursor + 1) % pool.length;

      if (audio.muted) return;

      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Some browsers reject seeking before the clip has metadata.
      }

      const attempt = audio.play();
      if (attempt && typeof attempt.catch === "function") {
        attempt.catch(() => {});
      }
    }

    ensureMusicGain() {
      if (this.musicGain || this.musicGainFailed || !this.music) return;

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        this.musicGainFailed = true;
        return;
      }

      try {
        this.musicContext = new AudioContextClass();
        const source = this.musicContext.createMediaElementSource(this.music);
        this.musicGain = this.musicContext.createGain();
        this.musicGain.gain.value = 0;
        source.connect(this.musicGain);
        this.musicGain.connect(this.musicContext.destination);
      } catch {
        this.musicContext = null;
        this.musicGain = null;
        this.musicGainFailed = true;
      }
    }

    setMusicVolume(value, fadeSeconds = 0) {
      const target = Math.max(0, Math.min(1, value));

      if (this.musicGain) {
        const gain = this.musicGain.gain;
        const now = this.musicContext.currentTime;

        if (typeof gain.cancelAndHoldAtTime === "function") {
          gain.cancelAndHoldAtTime(now);
        } else {
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(gain.value, now);
        }

        if (fadeSeconds > 0) {
          gain.linearRampToValueAtTime(target, now + fadeSeconds);
        } else {
          gain.setValueAtTime(target, now);
        }
        return;
      }

      if (this.music) {
        this.music.volume = target;
      }
    }

    playMusic({ restart = false, fade = MUSIC.fadeIn } = {}) {
      this.preload();
      if (!this.music) return;

      this.ensureMusicGain();

      if (this.musicContext && this.musicContext.state === "suspended") {
        this.musicContext.resume().catch(() => {});
      }

      window.clearTimeout(this.musicStopTimer);
      this.musicStopTimer = null;
      window.clearTimeout(this.musicDuckTimer);
      this.musicDuckTimer = null;
      this.musicWanted = true;

      if (restart) {
        try {
          this.music.currentTime = 0;
        } catch {
          // Seeking before metadata is ready is harmless here.
        }
      }

      if (this.music.paused) {
        const attempt = this.music.play();
        if (attempt && typeof attempt.catch === "function") {
          attempt.catch(() => {});
        }
      }

      this.setMusicVolume(MUSIC.volume, fade / 1000);
    }

    pauseMusic() {
      window.clearTimeout(this.musicStopTimer);
      this.musicStopTimer = null;
      window.clearTimeout(this.musicDuckTimer);
      this.musicDuckTimer = null;
      this.musicWanted = false;
      if (!this.music) return;

      this.setMusicVolume(0, 0);
      this.music.pause();
    }

    stopMusic() {
      window.clearTimeout(this.musicStopTimer);
      this.musicStopTimer = null;
      window.clearTimeout(this.musicDuckTimer);
      this.musicDuckTimer = null;
      this.musicWanted = false;
      if (!this.music) return;

      if (this.music.paused) {
        this.setMusicVolume(0, 0);
        try {
          this.music.currentTime = 0;
        } catch {
          // Ignore seeking errors on freshly loaded media.
        }
        return;
      }

      this.setMusicVolume(0, MUSIC.fadeOut / 1000);
      this.musicStopTimer = window.setTimeout(() => {
        this.musicStopTimer = null;
        if (!this.music) return;
        this.music.pause();
        try {
          this.music.currentTime = 0;
        } catch {
          // Ignore seeking errors on freshly loaded media.
        }
      }, MUSIC.fadeOut + 40);
    }

    duckMusic() {
      if (!this.music || !this.musicWanted || this.music.paused) return;

      window.clearTimeout(this.musicDuckTimer);
      this.setMusicVolume(MUSIC.duckVolume, 0.045);
      this.musicDuckTimer = window.setTimeout(() => {
        this.musicDuckTimer = null;
        if (!this.music || !this.musicWanted || this.music.paused) return;
        this.setMusicVolume(MUSIC.volume, MUSIC.duckRecover / 1000);
      }, MUSIC.duckHold);
    }

    resumeMusicIfNeeded() {
      if (!this.music || !this.musicWanted) return;

      if (this.musicContext && this.musicContext.state === "suspended") {
        this.musicContext.resume().catch(() => {});
      }

      if (this.music.paused) {
        this.playMusic({ fade: 250 });
      }
    }

    playHit(weapon, targetId) {
      this.duckMusic();
      this.play(weapon === "sword" ? "sword" : "slap");
      this.play(targetId === "patrick" ? "patrickHurt" : "peterHurt");
    }
  }

  const sfx = new SoundEngine();

  // ── Image loading and fallbacks ──────────────────────────────────────────

  function loadCharacterArt(id) {
    const def = FIGHTER_DEFS[id];
    const image = new Image();
    let sourceIndex = 0;
    art[id].element = image;

    image.decoding = "async";

    image.addEventListener("load", () => {
      art[id].loaded = true;
      art[id].failed = false;
      def.hudImage.src = image.src;
    });

    image.addEventListener("error", () => {
      sourceIndex += 1;
      if (sourceIndex < def.imageSources.length) {
        image.src = def.imageSources[sourceIndex];
      } else {
        art[id].failed = true;
        markPortraitMissing(def);
      }
    });

    image.src = def.imageSources[sourceIndex];
  }

  function markPortraitMissing(def) {
    const portrait = def.hudImage.parentElement;
    if (portrait) {
      portrait.classList.add("is-missing");
      portrait.dataset.initial = def.name.charAt(0);
    }
  }

  function loadAllArt() {
    loadCharacterArt("patrick");
    loadCharacterArt("peter");
  }

  // ── Canvas and arena dimensions ──────────────────────────────────────────

  const view = {
    width: 0,
    height: 0,
    dpr: 1,
  };

  const arena = {
    x: 0,
    y: 0,
    size: 0,
    cx: 0,
    cy: 0,
  };

  let resizeQueued = false;

  function radiusForArena() {
    return clamp(arena.size * 0.078, 12, 54);
  }

  function queueLayout() {
    if (resizeQueued) return;
    resizeQueued = true;
    window.requestAnimationFrame(() => {
      resizeQueued = false;
      layoutCanvas();
    });
  }

  function layoutCanvas() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);

    view.width = width;
    view.height = height;
    view.dpr = dpr;

    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const hudBounds = dom.hud.getBoundingClientRect();
    const shortLandscape = height < 600 && width > height;
    const topClearance = hudBounds.bottom + (shortLandscape ? 12 : clamp(height * 0.028, 15, 27));
    const bottomClearance = shortLandscape ? 54 : 76;
    const sideClearance = clamp(width * 0.04, 11, 36);

    const halfAvailable = Math.min(
      height / 2 - topClearance,
      height / 2 - bottomClearance,
      width / 2 - sideClearance
    );
    const nextSize = Math.max(SETTINGS.minArena, Math.floor(halfAvailable * 2));
    const oldArena = {
      x: arena.x,
      y: arena.y,
      size: arena.size,
      cx: arena.cx,
      cy: arena.cy,
    };

    arena.size = nextSize;
    arena.cx = width / 2;
    arena.cy = height / 2;
    arena.x = Math.round(arena.cx - nextSize / 2);
    arena.y = Math.round(arena.cy - nextSize / 2);

    if (oldArena.size > 0 && oldArena.size !== nextSize) {
      const ratio = nextSize / oldArena.size;
      state.players.forEach((player) => {
        player.x = arena.cx + (player.x - oldArena.cx) * ratio;
        player.y = arena.cy + (player.y - oldArena.cy) * ratio;
        player.radius = radiusForArena();
        player.vx *= ratio;
        player.vy *= ratio;
        constrainToArena(player);
      });

      const scaleEffect = (effect) => {
        effect.x = arena.cx + (effect.x - oldArena.cx) * ratio;
        effect.y = arena.cy + (effect.y - oldArena.cy) * ratio;
        effect.vx = (effect.vx || 0) * ratio;
        effect.vy = (effect.vy || 0) * ratio;
        if (effect.size) effect.size *= ratio;
        if (effect.width) effect.width *= ratio;
        if (effect.height) effect.height *= ratio;
        if (effect.radius) effect.radius *= ratio;
        if (effect.endRadius) effect.endRadius *= ratio;
        if (effect.gravity) effect.gravity *= ratio;
      };

      state.particles.forEach(scaleEffect);
      state.confetti.forEach(scaleEffect);
      state.floaters.forEach((floater) => {
        floater.x = arena.cx + (floater.x - oldArena.cx) * ratio;
        floater.y = arena.cy + (floater.y - oldArena.cy) * ratio;
        floater.velocityY *= ratio;
        floater.size *= ratio;
      });
      state.shake *= ratio;
    }
  }

  // ── Game state ──────────────────────────────────────────────────────────

  const state = {
    mode: "ready",
    players: [],
    particles: [],
    confetti: [],
    floaters: [],
    shake: 0,
    winner: null,
    loser: null,
    time: 0,
    elapsed: 0,
    lastFrame: 0,
    accumulator: 0,
    resultTimer: null,
    startScreenTimer: null,
  };

  function constrainToArena(player) {
    const padding = Math.max(2, arena.size * 0.006);
    const left = arena.x + padding + player.radius;
    const right = arena.x + arena.size - padding - player.radius;
    const top = arena.y + padding + player.radius;
    const bottom = arena.y + arena.size - padding - player.radius;

    player.x = clamp(player.x, left, right);
    player.y = clamp(player.y, top, bottom);
  }

  function createPlayer(def) {
    const weaponDirection = Math.random() < 0.5 ? -1 : 1;

    return {
      def,
      id: def.id,
      name: def.name,
      hp: SETTINGS.maxHp,
      radius: radiusForArena(),
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      boost: 0,
      weapon: {
        angle: random(0, TAU),
        speed: SETTINGS.weaponSpeed,
        direction: weaponDirection,
        swing: 0,
      },
      cooldown: 0.5,
      hitFlash: 0,
      phase: random(0, TAU),
    };
  }

  function randomSpawn(player, side) {
    const r = player.radius;
    const margin = Math.max(r * 1.5, arena.size * 0.075);
    const top = arena.y + margin;
    const bottom = arena.y + arena.size - margin;

    let x;
    if (side === "left") {
      x = random(arena.x + margin, arena.x + arena.size * 0.39);
    } else {
      x = random(arena.x + arena.size * 0.61, arena.x + arena.size - margin);
    }

    player.x = x;
    player.y = random(top, bottom);
  }

  function createRound() {
    const patrick = createPlayer(FIGHTER_DEFS.patrick);
    const peter = createPlayer(FIGHTER_DEFS.peter);

    randomSpawn(patrick, "left");
    randomSpawn(peter, "right");

    const minimumGap = Math.max(patrick.radius * 2.8, arena.size * 0.16);
    const startX1 = patrick.x;
    const startY1 = patrick.y;
    let attempts = 0;

    while (
      Math.hypot(peter.x - patrick.x, peter.y - patrick.y) < minimumGap &&
      attempts < 18
    ) {
      peter.y = random(
        arena.y + peter.radius * 1.5,
        arena.y + arena.size - peter.radius * 1.5
      );
      attempts += 1;
    }

    patrick.x = startX1;
    patrick.y = startY1;

    [patrick, peter].forEach((player) => {
      const angle = random(0, TAU);
      const speed = arena.size * SETTINGS.moveSpeed;
      player.vx = Math.cos(angle) * speed;
      player.vy = Math.sin(angle) * speed;
      constrainToArena(player);
    });

    return [patrick, peter];
  }

  function updateHealthUI(player, animate = true) {
    const ref = healthRefs[player.id];
    if (!ref) return;

    const hp = clamp(player.hp, 0, SETTINGS.maxHp);
    ref.hp.textContent = String(hp);
    ref.bar.style.transform = `scaleX(${hp / SETTINGS.maxHp})`;
    ref.track.setAttribute("aria-valuenow", String(hp));
    ref.track.setAttribute("aria-valuetext", `${hp} out of ${SETTINGS.maxHp} health`);
    ref.track.classList.toggle("is-critical", hp > 0 && hp <= 30);

    if (animate) {
      ref.hp.classList.remove("is-popping");
      // Force the pop animation to restart when several hits arrive in a row.
      void ref.hp.offsetWidth;
      ref.hp.classList.add("is-popping");
    }
  }

  function resetHealthUI(animate = false) {
    Object.keys(healthRefs).forEach((id) => {
      const ref = healthRefs[id];
      const player = state.players.find((candidate) => candidate.id === id);
      const hp = player ? player.hp : SETTINGS.maxHp;
      ref.hp.textContent = String(hp);
      ref.bar.style.transform = `scaleX(${hp / SETTINGS.maxHp})`;
      ref.track.setAttribute("aria-valuenow", String(hp));
      ref.track.setAttribute("aria-valuetext", `${hp} out of ${SETTINGS.maxHp} health`);
      ref.track.classList.remove("is-critical");
      if (!animate) {
        ref.hp.classList.remove("is-popping");
      }
    });
  }

  function dismissStartScreen() {
    if (dom.startScreen.hidden) return;
    dom.startScreen.classList.add("is-closing");
    if (state.startScreenTimer) window.clearTimeout(state.startScreenTimer);
    state.startScreenTimer = window.setTimeout(
      () => {
        dom.startScreen.hidden = true;
      },
      reduceMotion ? 20 : 370
    );
  }

  function showResultScreen() {
    if (state.mode !== "over" || !state.winner) return;

    dom.resultCard.dataset.winner = state.winner.id;
    dom.winnerName.textContent = `${state.winner.name} wins`;
    dom.resultScreen.hidden = false;
    dom.announcer.textContent = `${state.winner.name} wins the round.`;

    window.requestAnimationFrame(() => {
      dom.restartBtn.focus({ preventScroll: true });
    });
  }

  function beginRound() {
    sfx.unlock();
    sfx.playMusic({
      restart: state.mode === "ready" || state.mode === "over",
    });
    if (state.resultTimer) {
      window.clearTimeout(state.resultTimer);
      state.resultTimer = null;
    }

    state.mode = "playing";
    state.players = createRound();
    state.particles.length = 0;
    state.confetti.length = 0;
    state.floaters.length = 0;
    state.shake = 0;
    state.winner = null;
    state.loser = null;
    state.elapsed = 0;
    state.accumulator = 0;
    state.lastFrame = 0;

    dom.resultScreen.hidden = true;
    dom.pauseScreen.hidden = true;
    dom.matchControls.hidden = false;
    dom.resultCard.dataset.winner = "";
    resetHealthUI(false);

    state.players.forEach((player) => updateHealthUI(player, false));
    dom.announcer.textContent = "Battle started. Patrick versus Peter.";

    dismissStartScreen();
  }

  function pauseGame() {
    if (state.mode !== "playing") return;

    state.mode = "paused";
    sfx.pauseMusic();
    state.accumulator = 0;
    state.shake = 0;
    dom.matchControls.hidden = true;
    dom.pauseScreen.hidden = false;
    dom.announcer.textContent = "Match paused.";

    window.requestAnimationFrame(() => {
      dom.resumeBtn.focus({ preventScroll: true });
    });
  }

  function resumeGame() {
    if (state.mode !== "paused") return;

    state.mode = "playing";
    sfx.playMusic({ fade: 260 });
    state.lastFrame = 0;
    state.accumulator = 0;
    dom.pauseScreen.hidden = true;
    dom.matchControls.hidden = false;
    dom.announcer.textContent = "Battle resumed.";
    dom.pauseBtn.focus({ preventScroll: true });
  }

  function goHome() {
    if (state.resultTimer) {
      window.clearTimeout(state.resultTimer);
      state.resultTimer = null;
    }
    if (state.startScreenTimer) {
      window.clearTimeout(state.startScreenTimer);
      state.startScreenTimer = null;
    }

    state.mode = "ready";
    sfx.stopMusic();
    state.players = [];
    state.particles.length = 0;
    state.confetti.length = 0;
    state.floaters.length = 0;
    state.shake = 0;
    state.winner = null;
    state.loser = null;
    state.elapsed = 0;
    state.accumulator = 0;
    state.lastFrame = 0;

    dom.resultScreen.hidden = true;
    dom.pauseScreen.hidden = true;
    dom.matchControls.hidden = true;
    dom.resultCard.dataset.winner = "";
    dom.startScreen.hidden = false;
    dom.startScreen.classList.remove("is-closing");

    const intro = dom.startScreen.querySelector(".intro");
    if (intro) {
      intro.style.animation = "none";
      void intro.offsetWidth;
      intro.style.animation = "";
    }

    resetHealthUI(false);
    dom.announcer.textContent = "Ready for a new battle.";
    window.requestAnimationFrame(() => {
      dom.startBtn.focus({ preventScroll: true });
    });
  }

  function endRound(winner, loser) {
    if (state.mode !== "playing") return;

    state.mode = "over";
    sfx.stopMusic();
    state.winner = winner;
    state.loser = loser;
    state.shake = Math.max(state.shake, reduceMotion ? 0 : 11);
    dom.matchControls.hidden = true;
    dom.pauseScreen.hidden = true;

    updateHealthUI(loser, true);
    spawnFinalBurst(loser, winner);
    spawnConfetti(winner);

    dom.resultCard.dataset.winner = winner.id;
    dom.winnerName.textContent = `${winner.name} wins`;
    dom.announcer.textContent = `${winner.name} wins the round!`;

    state.resultTimer = window.setTimeout(
      showResultScreen,
      reduceMotion ? 240 : 880
    );
  }

  // ── Physics and combat ───────────────────────────────────────────────────

  function reflectFromWalls(player) {
    const padding = Math.max(2, arena.size * 0.006);
    const left = arena.x + padding + player.radius;
    const right = arena.x + arena.size - padding - player.radius;
    const top = arena.y + padding + player.radius;
    const bottom = arena.y + arena.size - padding - player.radius;

    if (player.x < left) {
      player.x = left + (left - player.x);
      player.vx = Math.abs(player.vx);
    } else if (player.x > right) {
      player.x = right - (player.x - right);
      player.vx = -Math.abs(player.vx);
    }

    if (player.y < top) {
      player.y = top + (top - player.y);
      player.vy = Math.abs(player.vy);
    } else if (player.y > bottom) {
      player.y = bottom - (player.y - bottom);
      player.vy = -Math.abs(player.vy);
    }

    constrainToArena(player);
  }

  function enforceCruiseSpeed(player) {
    const boostRatio = clamp(player.boost / SETTINGS.boostDuration, 0, 1);
    const targetSpeed =
      arena.size *
      SETTINGS.moveSpeed *
      (1 + (SETTINGS.boostMultiplier - 1) * boostRatio);
    const currentSpeed = Math.hypot(player.vx, player.vy);

    if (currentSpeed < 0.0001) {
      const angle = random(0, TAU);
      player.vx = Math.cos(angle) * targetSpeed;
      player.vy = Math.sin(angle) * targetSpeed;
      return;
    }

    const scale = targetSpeed / currentSpeed;
    player.vx *= scale;
    player.vy *= scale;
  }

  function resolvePlayerCollision(first, second) {
    let dx = second.x - first.x;
    let dy = second.y - first.y;
    let distance = Math.hypot(dx, dy);
    const minimumDistance = first.radius + second.radius;

    if (distance >= minimumDistance) return;

    if (distance < 0.0001) {
      const angle = random(0, TAU);
      dx = Math.cos(angle);
      dy = Math.sin(angle);
      distance = 0.0001;
    }

    const nx = dx / distance;
    const ny = dy / distance;
    const overlap = minimumDistance - distance;
    const separation = overlap / 2 + 0.2;

    first.x -= nx * separation;
    first.y -= ny * separation;
    second.x += nx * separation;
    second.y += ny * separation;

    const relativeX = second.vx - first.vx;
    const relativeY = second.vy - first.vy;
    const velocityAlongNormal = relativeX * nx + relativeY * ny;

    if (velocityAlongNormal < 0) {
      const restitution = 0.97;
      const impulse = (-(1 + restitution) * velocityAlongNormal) / 2;
      first.vx -= impulse * nx;
      first.vy -= impulse * ny;
      second.vx += impulse * nx;
      second.vy += impulse * ny;
    }

    constrainToArena(first);
    constrainToArena(second);
  }

  function getWeaponAngle(player) {
    return (
      player.weapon.angle -
      player.weapon.direction * player.weapon.swing * 0.19
    );
  }

  function closestPointOnSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) {
      return { x: x1, y: y1 };
    }

    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lengthSquared, 0, 1);
    return {
      x: x1 + t * dx,
      y: y1 + t * dy,
    };
  }

  function swordHits(target, attacker) {
    const angle = getWeaponAngle(attacker);
    const startRadius = attacker.radius * 0.95;
    const endRadius = attacker.radius * 2.65;
    const startX = attacker.x + Math.cos(angle) * startRadius;
    const startY = attacker.y + Math.sin(angle) * startRadius;
    const endX = attacker.x + Math.cos(angle) * endRadius;
    const endY = attacker.y + Math.sin(angle) * endRadius;
    const nearest = closestPointOnSegment(
      target.x,
      target.y,
      startX,
      startY,
      endX,
      endY
    );
    const distance = Math.hypot(target.x - nearest.x, target.y - nearest.y);
    const bladeRadius = Math.max(3, attacker.radius * 0.065);

    return {
      hit: distance < target.radius + bladeRadius,
      nearest,
    };
  }

  function slapHits(target, attacker) {
    const angle = getWeaponAngle(attacker);
    const orbit = attacker.radius * 1.76;
    const handX = attacker.x + Math.cos(angle) * orbit;
    const handY = attacker.y + Math.sin(angle) * orbit;
    const distance = Math.hypot(target.x - handX, target.y - handY);

    return {
      hit: distance < target.radius + attacker.radius * 0.67,
      nearest: { x: handX, y: handY },
    };
  }

  function contactPoint(target, weaponPoint) {
    const dx = weaponPoint.x - target.x;
    const dy = weaponPoint.y - target.y;
    const distance = Math.hypot(dx, dy) || 1;
    return {
      x: target.x + (dx / distance) * target.radius * 0.88,
      y: target.y + (dy / distance) * target.radius * 0.88,
    };
  }

  function registerHit(attacker, target, weaponPoint) {
    const impact = contactPoint(target, weaponPoint);

    target.hp = Math.max(0, target.hp - SETTINGS.damage);
    target.hitFlash = 1;
    attacker.cooldown = SETTINGS.hitCooldown;
    attacker.weapon.swing = 1;
    attacker.boost = SETTINGS.boostDuration;

    const awayX = target.x - attacker.x;
    const awayY = target.y - attacker.y;
    const awayLength = Math.hypot(awayX, awayY) || 1;
    const knockback = arena.size * 0.042;
    target.vx += (awayX / awayLength) * knockback;
    target.vy += (awayY / awayLength) * knockback;

    state.shake = Math.min(
      reduceMotion ? 0 : 9,
      state.shake + (reduceMotion ? 0 : 5.5)
    );

    spawnImpact(impact.x, impact.y, attacker, target);
    spawnDamageNumber(target, attacker);
    updateHealthUI(target, true);
    sfx.playHit(attacker.def.weapon, target.id);

    if (target.hp <= 0) {
      endRound(attacker, target);
    }
  }

  function updateBattle(dt) {
    state.elapsed += dt;

    state.players.forEach((player) => {
      player.cooldown = Math.max(0, player.cooldown - dt);
      player.hitFlash = Math.max(0, player.hitFlash - dt * 4.5);
      player.boost = Math.max(0, player.boost - dt);
      player.weapon.swing = Math.max(0, player.weapon.swing - dt * 4.9);
      player.weapon.angle = normalizeAngle(
        player.weapon.angle +
          player.weapon.speed * player.weapon.direction * dt
      );

      player.x += player.vx * dt;
      player.y += player.vy * dt;
      reflectFromWalls(player);
      enforceCruiseSpeed(player);
    });

    if (state.players.length === 2) {
      resolvePlayerCollision(state.players[0], state.players[1]);
      reflectFromWalls(state.players[0]);
      reflectFromWalls(state.players[1]);
      enforceCruiseSpeed(state.players[0]);
      enforceCruiseSpeed(state.players[1]);
    }

    for (const attacker of state.players) {
      if (state.mode !== "playing") break;
      if (attacker.cooldown > 0 || attacker.hp <= 0) continue;

      const target = state.players.find((player) => player !== attacker);
      if (!target || target.hp <= 0) continue;

      const result =
        attacker.def.weapon === "sword"
          ? swordHits(target, attacker)
          : slapHits(target, attacker);

      if (result.hit) {
        registerHit(attacker, target, result.nearest);
      }
    }
  }

  // ── Effects ──────────────────────────────────────────────────────────────

  function spawnImpact(x, y, attacker, target) {
    const palette = [
      attacker.def.color,
      attacker.def.soft,
      target.def.color,
      "#ffffff",
    ];
    const amount = reduceMotion ? 8 : 21;
    const directionX = x - target.x;
    const directionY = y - target.y;
    const baseAngle = Math.atan2(directionY, directionX);

    for (let i = 0; i < amount; i += 1) {
      const angle = baseAngle + random(-1.75, 1.75);
      const speed = arena.size * random(0.08, 0.38);
      const life = random(0.22, 0.58);

      state.particles.push({
        kind: Math.random() < 0.2 ? "dot" : "spark",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: random(1.1, 3.2),
        life,
        maxLife: life,
        color: palette[Math.floor(Math.random() * palette.length)],
        drag: 0.92,
        gravity: arena.size * 0.56,
      });
    }

    state.particles.push({
      kind: "ring",
      x,
      y,
      vx: 0,
      vy: 0,
      radius: target.radius * 0.28,
      endRadius: target.radius * 1.75,
      life: 0.34,
      maxLife: 0.34,
      color: attacker.def.soft,
    });

    state.particles.push({
      kind: "flash",
      x,
      y,
      vx: 0,
      vy: 0,
      radius: target.radius * 0.85,
      life: 0.15,
      maxLife: 0.15,
      color: attacker.def.color,
    });
  }

  function spawnDamageNumber(target, attacker) {
    const fontSize = clamp(arena.size * 0.043, 19, 31);
    state.floaters.push({
      x: target.x + random(-target.radius * 0.2, target.radius * 0.2),
      y: target.y - target.radius * 0.7,
      velocityY: -arena.size * 0.075,
      text: `-${SETTINGS.damage}`,
      color: attacker.def.color,
      life: 0.82,
      maxLife: 0.82,
      size: fontSize,
    });
  }

  function spawnFinalBurst(loser, winner) {
    const amount = reduceMotion ? 18 : 42;
    for (let i = 0; i < amount; i += 1) {
      const angle = random(0, TAU);
      const speed = arena.size * random(0.12, 0.68);
      const life = random(0.4, 1);
      state.particles.push({
        kind: Math.random() < 0.4 ? "dot" : "spark",
        x: loser.x,
        y: loser.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: random(1.4, 3.8),
        life,
        maxLife: life,
        color: [winner.def.color, winner.def.soft, "#ffffff"][i % 3],
        drag: 0.93,
        gravity: arena.size * 0.5,
      });
    }

    state.particles.push({
      kind: "ring",
      x: loser.x,
      y: loser.y,
      vx: 0,
      vy: 0,
      radius: loser.radius * 0.5,
      endRadius: arena.size * 0.35,
      life: 0.7,
      maxLife: 0.7,
      color: winner.def.color,
    });
  }

  function spawnConfetti(winner) {
    const confettiPalette = [
      winner.def.color,
      winner.def.soft,
      "#ff6da9",
      "#ffd84f",
      "#51f4dd",
      "#7d9bff",
      "#ffffff",
    ];
    const amount = reduceMotion ? 45 : 135;

    for (let i = 0; i < amount; i += 1) {
      const angle = random(-Math.PI * 0.92, -Math.PI * 0.08);
      const speed = arena.size * random(0.18, 0.8);
      const life = random(2.1, 3.8);
      const width = random(3, 7);
      const height = random(6, 13);

      state.confetti.push({
        x: arena.cx + random(-arena.size * 0.12, arena.size * 0.12),
        y: arena.cy + random(-arena.size * 0.08, arena.size * 0.16),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: arena.size * 0.72,
        drag: 0.985,
        width: clamp(width, 2.5, 8),
        height: clamp(height, 4, 14),
        rotation: random(0, TAU),
        spin: random(-8, 8),
        life,
        maxLife: life,
        color: confettiPalette[Math.floor(Math.random() * confettiPalette.length)],
        bounces: 0,
      });
    }
  }

  function updateEffects(dt) {
    state.shake = Math.max(0, state.shake - dt * 42);

    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const particle = state.particles[i];
      particle.life -= dt;

      if (particle.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }

      if (particle.kind === "ring") {
        const progress = 1 - particle.life / particle.maxLife;
        particle.radius =
          particle.radius +
          (particle.endRadius - particle.radius) * (1 - Math.exp(-dt * 15));
        particle.progress = progress;
        continue;
      }

      if (particle.vx || particle.vy) {
        const drag = Math.pow(particle.drag || 0.94, dt * 60);
        particle.vx *= drag;
        particle.vy *= drag;
        particle.vy += (particle.gravity || 0) * dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
      }
    }

    for (let i = state.confetti.length - 1; i >= 0; i -= 1) {
      const piece = state.confetti[i];
      piece.life -= dt;

      if (piece.life <= 0) {
        state.confetti.splice(i, 1);
        continue;
      }

      piece.vx *= Math.pow(piece.drag, dt * 60);
      piece.vy += piece.gravity * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.rotation += piece.spin * dt;

      const floor = arena.y + arena.size * 0.96;
      const left = arena.x + arena.size * 0.03;
      const right = arena.x + arena.size * 0.97;

      if (piece.y > floor && piece.vy > 0 && piece.bounces < 2) {
        piece.y = floor;
        piece.vy *= -0.38;
        piece.vx *= 0.78;
        piece.spin *= 0.75;
        piece.bounces += 1;
      }

      if (piece.x < left) {
        piece.x = left;
        piece.vx = Math.abs(piece.vx) * 0.7;
      } else if (piece.x > right) {
        piece.x = right;
        piece.vx = -Math.abs(piece.vx) * 0.7;
      }
    }

    for (let i = state.floaters.length - 1; i >= 0; i -= 1) {
      const floater = state.floaters[i];
      floater.life -= dt;
      floater.y += floater.velocityY * dt;
      floater.velocityY *= Math.pow(0.95, dt * 60);

      if (floater.life <= 0) {
        state.floaters.splice(i, 1);
      }
    }
  }

  // ── Rendering ────────────────────────────────────────────────────────────

  function draw(time) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, view.width, view.height);

    if (!arena.size) return;

    drawArenaInterior();

    const shakeX = state.shake > 0 ? random(-state.shake, state.shake) : 0;
    const shakeY = state.shake > 0 ? random(-state.shake, state.shake) : 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(arena.x + 1, arena.y + 1, arena.size - 2, arena.size - 2);
    ctx.clip();
    ctx.translate(shakeX, shakeY);

    state.players.forEach((player) => drawFighterAura(player, time));
    state.players.forEach((player) => drawFighterBody(player, time));
    state.players.forEach((player) => drawWeapon(player, time));
    drawParticles();
    drawDamageNumbers();

    ctx.restore();

    drawConfetti();
    drawNeonBorder(time);
  }

  function drawArenaInterior() {
    ctx.save();
    ctx.fillStyle = "#000";
    ctx.fillRect(arena.x, arena.y, arena.size, arena.size);

    const glow = ctx.createRadialGradient(
      arena.cx,
      arena.cy,
      arena.size * 0.03,
      arena.cx,
      arena.cy,
      arena.size * 0.7
    );
    glow.addColorStop(0, "rgba(19, 12, 25, 0.36)");
    glow.addColorStop(0.58, "rgba(7, 5, 10, 0.14)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(arena.x, arena.y, arena.size, arena.size);

    ctx.globalAlpha = 0.055;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      arena.x + arena.size * 0.018,
      arena.y + arena.size * 0.018,
      arena.size * 0.964,
      arena.size * 0.964
    );
    ctx.restore();
  }

  function drawFighterAura(player, time) {
    const isWinner = state.mode === "over" && state.winner === player;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.15 + player.phase);
    const winnerBoost = isWinner ? 0.65 : 0;
    const rush = player.boost > 0 ? player.boost / SETTINGS.boostDuration : 0;
    const radius = player.radius * (2.05 + pulse * 0.12 + winnerBoost * 0.25 + rush * 0.22);
    const glowStrength =
      0.2 + pulse * 0.055 + winnerBoost * 0.12 + rush * 0.08;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const halo = ctx.createRadialGradient(
      player.x,
      player.y,
      player.radius * 0.45,
      player.x,
      player.y,
      radius
    );
    halo.addColorStop(0, `rgba(${player.def.rgb}, ${glowStrength + 0.12})`);
    halo.addColorStop(0.42, `rgba(${player.def.rgb}, ${glowStrength})`);
    halo.addColorStop(1, `rgba(${player.def.rgb}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(player.x, player.y, radius, 0, TAU);
    ctx.fill();

    if (isWinner) {
      ctx.globalAlpha = 0.18 + pulse * 0.12;
      ctx.strokeStyle = player.def.soft;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius * 1.46 + pulse * 6, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFighterBody(player, time) {
    const { radius, x, y, def } = player;
    const isWinner = state.mode === "over" && state.winner === player;
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.15 + player.phase);

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.clip();
    ctx.fillStyle = "#0a0a0c";
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    const image = art[def.id];
    if (image.loaded) {
      const source = image.element;
      const sourceWidth = source.naturalWidth || source.width;
      const sourceHeight = source.naturalHeight || source.height;
      const sourceSide = Math.min(sourceWidth, sourceHeight);
      const sourceX = (sourceWidth - sourceSide) / 2;
      const sourceY = (sourceHeight - sourceSide) / 2;

      ctx.drawImage(
        source,
        sourceX,
        sourceY,
        sourceSide,
        sourceSide,
        x - radius,
        y - radius,
        radius * 2,
        radius * 2
      );
    } else {
      const placeholder = ctx.createRadialGradient(
        x - radius * 0.25,
        y - radius * 0.3,
        radius * 0.08,
        x,
        y,
        radius
      );
      placeholder.addColorStop(0, `rgba(${def.rgb}, 0.42)`);
      placeholder.addColorStop(0.7, `rgba(${def.rgb}, 0.17)`);
      placeholder.addColorStop(1, "rgba(0, 0, 0, 0.88)");
      ctx.fillStyle = placeholder;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

      ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
      ctx.font = `900 ${radius * 0.9}px "Arial Black", Impact, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(def.name.charAt(0), x, y + radius * 0.04);
    }

    const shade = ctx.createLinearGradient(x, y - radius, x, y + radius);
    shade.addColorStop(0, "rgba(255, 255, 255, 0.08)");
    shade.addColorStop(0.48, "rgba(255, 255, 255, 0)");
    shade.addColorStop(1, "rgba(0, 0, 0, 0.28)");
    ctx.fillStyle = shade;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);

    if (player.hitFlash > 0) {
      const alpha = player.hitFlash * 0.56;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Bright rim and outer glow.
    ctx.save();
    const ring = ctx.createLinearGradient(
      x - radius,
      y - radius,
      x + radius,
      y + radius
    );
    ring.addColorStop(0, def.soft);
    ring.addColorStop(0.34, def.color);
    ring.addColorStop(0.72, "#ffffff");
    ring.addColorStop(1, def.color);

    ctx.strokeStyle = ring;
    ctx.lineWidth = Math.max(1.5, radius * 0.055);
    ctx.shadowColor = `rgba(${def.rgb}, 0.9)`;
    ctx.shadowBlur = radius * (0.4 + pulse * 0.14 + (isWinner ? 0.35 : 0));
    ctx.beginPath();
    ctx.arc(x, y, radius - ctx.lineWidth * 0.45, 0, TAU);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.82;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = Math.max(1, radius * 0.014);
    ctx.beginPath();
    const start = -Math.PI * 0.72 + time * 0.34;
    ctx.arc(x, y, radius - ctx.lineWidth * 0.5, start, start + 0.9);
    ctx.stroke();
    ctx.restore();

    if (isWinner) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(${def.rgb}, ${0.2 + pulse * 0.18})`;
      ctx.lineWidth = Math.max(1, radius * 0.02);
      ctx.beginPath();
      ctx.arc(x, y, radius + radius * 0.18 + pulse * 4, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawWeapon(player, time) {
    if (player.def.weapon === "sword") {
      drawSwordWeapon(player, time);
    } else {
      drawSlapWeapon(player, time);
    }
  }

  function drawSwordWeapon(player, time) {
    const radius = player.radius;
    const swing = player.weapon.swing;
    const angle = getWeaponAngle(player);
    const direction = player.weapon.direction;
    const trailStep = clamp(player.weapon.speed * 0.018, 0.055, 0.12);

    ctx.save();

    // Ghost blades create a soft, readable trail without a heavy blur pass.
    for (let i = 3; i >= 1; i -= 1) {
      const ghostAngle = angle - direction * trailStep * i;
      ctx.save();
      ctx.translate(player.x, player.y);
      ctx.rotate(ghostAngle);
      ctx.globalAlpha = 0.065 * (4 - i);
      drawSwordGeometry(radius, false);
      ctx.restore();
    }

    if (swing > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(255, 255, 255, ${swing * 0.32})`;
      ctx.lineWidth = Math.max(1.5, radius * 0.03);
      ctx.beginPath();
      ctx.arc(
        player.x,
        player.y,
        radius * 1.95,
        angle - 0.58,
        angle + 0.08
      );
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(angle);
    const scale = 1 + swing * 0.055;
    ctx.scale(scale, scale);
    drawSwordGeometry(radius, true);
    ctx.restore();

    // A tiny living glint runs along the blade.
    const glintProgress = (time * 0.62 + player.phase * 0.13) % 1;
    const glintX =
      player.x +
      Math.cos(angle) * (radius * 1.35 + glintProgress * radius * 0.85);
    const glintY =
      player.y +
      Math.sin(angle) * (radius * 1.35 + glintProgress * radius * 0.85);

    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.beginPath();
    ctx.arc(glintX, glintY, Math.max(1, radius * 0.018), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawSwordGeometry(radius, withGlow) {
    const pommel = radius * 0.94;
    const gripEnd = radius * 1.18;
    const guard = radius * 1.34;
    const bladeEnd = radius * 2.65;

    ctx.lineCap = "round";

    // Grip shadow and leather wrap.
    ctx.strokeStyle = "#100c0d";
    ctx.lineWidth = radius * 0.18;
    ctx.beginPath();
    ctx.moveTo(pommel, 0);
    ctx.lineTo(gripEnd, 0);
    ctx.stroke();

    ctx.strokeStyle = "#7a4b2d";
    ctx.lineWidth = radius * 0.105;
    ctx.beginPath();
    ctx.moveTo(pommel + radius * 0.035, 0);
    ctx.lineTo(gripEnd - radius * 0.015, 0);
    ctx.stroke();

    // Pommel.
    ctx.fillStyle = "#f1c75b";
    ctx.beginPath();
    ctx.arc(pommel, 0, radius * 0.1, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 247, 188, 0.8)";
    ctx.lineWidth = Math.max(0.7, radius * 0.014);
    ctx.stroke();

    // Cross guard.
    if (withGlow) {
      ctx.shadowColor = "rgba(255, 105, 184, 0.82)";
      ctx.shadowBlur = radius * 0.42;
    }
    ctx.strokeStyle = "#f2cc66";
    ctx.lineWidth = radius * 0.095;
    ctx.beginPath();
    ctx.moveTo(guard, -radius * 0.34);
    ctx.quadraticCurveTo(guard + radius * 0.13, 0, guard, radius * 0.34);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 250, 204, 0.8)";
    ctx.lineWidth = Math.max(0.7, radius * 0.02);
    ctx.beginPath();
    ctx.moveTo(guard + radius * 0.01, -radius * 0.27);
    ctx.quadraticCurveTo(guard + radius * 0.09, 0, guard + radius * 0.01, radius * 0.27);
    ctx.stroke();

    // Tapered steel blade.
    if (withGlow) {
      ctx.shadowColor = "rgba(101, 230, 255, 0.68)";
      ctx.shadowBlur = radius * 0.5;
    }

    const blade = ctx.createLinearGradient(guard, 0, bladeEnd, 0);
    blade.addColorStop(0, "#b9e8f2");
    blade.addColorStop(0.38, "#f6ffff");
    blade.addColorStop(0.74, "#a7e8ff");
    blade.addColorStop(1, "#ffffff");

    ctx.beginPath();
    ctx.moveTo(guard + radius * 0.02, -radius * 0.115);
    ctx.lineTo(bladeEnd - radius * 0.19, -radius * 0.075);
    ctx.lineTo(bladeEnd, 0);
    ctx.lineTo(bladeEnd - radius * 0.19, radius * 0.075);
    ctx.lineTo(guard + radius * 0.02, radius * 0.115);
    ctx.closePath();
    ctx.fillStyle = blade;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = Math.max(0.65, radius * 0.014);
    ctx.stroke();

    ctx.strokeStyle = "rgba(17, 86, 111, 0.54)";
    ctx.lineWidth = Math.max(0.55, radius * 0.012);
    ctx.beginPath();
    ctx.moveTo(guard + radius * 0.08, 0);
    ctx.lineTo(bladeEnd - radius * 0.24, 0);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = Math.max(0.55, radius * 0.012);
    ctx.beginPath();
    ctx.moveTo(guard + radius * 0.14, -radius * 0.075);
    ctx.lineTo(bladeEnd - radius * 0.25, -radius * 0.035);
    ctx.stroke();

    if (withGlow) {
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.beginPath();
      ctx.arc(bladeEnd - radius * 0.08, 0, Math.max(0.8, radius * 0.018), 0, TAU);
      ctx.fill();
    }
  }

  function drawSlapWeapon(player, time) {
    const radius = player.radius;
    const swing = player.weapon.swing;
    const angle = getWeaponAngle(player);
    const direction = player.weapon.direction;
    const orbit = radius * (1.76 + swing * 0.2);
    const handSize = radius * 1.4 * (1 + swing * 0.18);
    const handX = player.x + Math.cos(angle) * orbit;
    const handY = player.y + Math.sin(angle) * orbit;
    const handRotation = angle + Math.PI / 2 + direction * swing * 0.58;
    const trailStep = clamp(player.weapon.speed * 0.025, 0.07, 0.16);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (let i = 3; i >= 1; i -= 1) {
      const ghostAngle = angle - direction * trailStep * i;
      const ghostX = player.x + Math.cos(ghostAngle) * orbit;
      const ghostY = player.y + Math.sin(ghostAngle) * orbit;
      drawHandGlyph(
        ghostX,
        ghostY,
        handSize,
        ghostAngle + Math.PI / 2 + direction * swing * 0.3,
        0.055 * (4 - i)
      );
    }

    const flare = ctx.createRadialGradient(
      handX,
      handY,
      handSize * 0.04,
      handX,
      handY,
      handSize * 1.1
    );
    flare.addColorStop(0, "rgba(255, 243, 152, 0.34)");
    flare.addColorStop(0.46, "rgba(255, 212, 55, 0.14)");
    flare.addColorStop(1, "rgba(255, 212, 55, 0)");
    ctx.fillStyle = flare;
    ctx.beginPath();
    ctx.arc(handX, handY, handSize * 1.1, 0, TAU);
    ctx.fill();

    ctx.restore();

    ctx.save();
    drawHandGlyph(handX, handY, handSize, handRotation, 1, true);
    ctx.restore();

    if (swing > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(255, 227, 104, ${swing * 0.34})`;
      ctx.lineWidth = Math.max(1.4, radius * 0.028);
      ctx.beginPath();
      ctx.arc(
        player.x,
        player.y,
        orbit,
        angle - direction * 0.7,
        angle - direction * 0.04,
        direction < 0
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawHandGlyph(x, y, size, rotation, alpha, withGlow = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotation);
    ctx.globalAlpha = alpha;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.round(size)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;

    if (withGlow) {
      ctx.shadowColor = "rgba(255, 219, 67, 0.95)";
      ctx.shadowBlur = size * 0.28;
    }

    ctx.fillStyle = "#ffe05a";
    ctx.fillText("✋", 0, 0);

    if (withGlow) {
      ctx.shadowBlur = size * 0.08;
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fillText("✋", 0, 0);
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    for (const particle of state.particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);

      if (particle.kind === "spark") {
        ctx.globalAlpha = alpha * 0.92;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = particle.size;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(particle.x, particle.y);
        ctx.lineTo(
          particle.x - particle.vx * 0.022,
          particle.y - particle.vy * 0.022
        );
        ctx.stroke();
      } else if (particle.kind === "dot") {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
        ctx.fill();
      } else if (particle.kind === "ring") {
        ctx.globalAlpha = alpha * 0.8;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = Math.max(1, 3 * alpha);
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.radius, 0, TAU);
        ctx.stroke();
      } else if (particle.kind === "flash") {
        const flash = ctx.createRadialGradient(
          particle.x,
          particle.y,
          0,
          particle.x,
          particle.y,
          particle.radius
        );
        flash.addColorStop(0, particle.color);
        flash.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.globalAlpha = alpha * 0.38;
        ctx.fillStyle = flash;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.radius, 0, TAU);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawDamageNumbers() {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const floater of state.floaters) {
      const progress = 1 - floater.life / floater.maxLife;
      const alpha = 1 - Math.pow(progress, 2.2);
      const scale = 1 + Math.sin(Math.min(progress * 4, 1) * Math.PI * 0.5) * 0.2;

      ctx.save();
      ctx.translate(floater.x, floater.y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${floater.size}px "Arial Black", Impact, sans-serif`;
      ctx.lineWidth = Math.max(3, floater.size * 0.14);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.82)";
      ctx.strokeText(floater.text, 0, 0);
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawConfetti() {
    if (!state.confetti.length) return;

    ctx.save();
    for (const piece of state.confetti) {
      const alpha = clamp(piece.life / 0.45, 0, 1);
      const fade = piece.life < 0.45 ? alpha : 1;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rotation);
      ctx.globalAlpha = fade;
      ctx.fillStyle = piece.color;
      ctx.fillRect(
        -piece.width / 2,
        -piece.height / 2,
        piece.width,
        piece.height
      );
      ctx.restore();
    }
    ctx.restore();
  }

  function drawNeonBorder(time) {
    const { x, y, size } = arena;
    const hueShift = normalizeAngle(time * 0.42) * (180 / Math.PI);
    let gradient;

    if (typeof ctx.createConicGradient === "function") {
      gradient = ctx.createConicGradient(
        normalizeAngle(time * 0.36),
        arena.cx,
        arena.cy
      );
      gradient.addColorStop(0, "#ff3288");
      gradient.addColorStop(0.14, "#ff5b4d");
      gradient.addColorStop(0.29, "#ffe75a");
      gradient.addColorStop(0.44, "#4dff9d");
      gradient.addColorStop(0.59, "#4ce9ff");
      gradient.addColorStop(0.73, "#6f79ff");
      gradient.addColorStop(0.88, "#e55cff");
      gradient.addColorStop(1, "#ff3288");
    } else {
      gradient = ctx.createLinearGradient(x, y, x + size, y + size);
      const stops = 6;
      for (let i = 0; i <= stops; i += 1) {
        gradient.addColorStop(
          i / stops,
          `hsl(${(hueShift + i * (360 / stops)) % 360} 100% 62%)`
        );
      }
    }

    ctx.save();
    ctx.strokeStyle = gradient;
    ctx.lineJoin = "miter";
    ctx.globalCompositeOperation = "lighter";

    // Broad bloom, then a tight neon stroke, then a white-hot core.
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = Math.max(12, size * 0.026);
    ctx.shadowColor = "rgba(171, 107, 255, 0.82)";
    ctx.shadowBlur = Math.max(26, size * 0.04);
    ctx.strokeRect(x, y, size, size);

    ctx.globalAlpha = 0.48;
    ctx.lineWidth = Math.max(4.5, size * 0.008);
    ctx.shadowBlur = Math.max(13, size * 0.02);
    ctx.strokeRect(x, y, size, size);

    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(1.5, size * 0.0034);
    ctx.shadowBlur = 9;
    ctx.strokeRect(x, y, size, size);

    ctx.globalCompositeOperation = "source-over";
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.64;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 1.2, y + 1.2, size - 2.4, size - 2.4);
    ctx.restore();
  }

  // ── Main loop and lifecycle ──────────────────────────────────────────────

  function tick(now) {
    if (!state.lastFrame) state.lastFrame = now;
    const frameDelta = clamp((now - state.lastFrame) / 1000, 0, 0.1);
    state.lastFrame = now;
    state.accumulator += frameDelta;

    let steps = 0;
    while (state.accumulator >= SETTINGS.fixedStep && steps < 12) {
      const dt = SETTINGS.fixedStep;
      state.time += dt;

      if (state.mode === "playing") {
        updateBattle(dt);
      }

      if (state.mode !== "paused") {
        updateEffects(dt);
      }

      state.accumulator -= dt;
      steps += 1;
    }

    if (steps === 12) {
      state.accumulator = 0;
    }

    draw(state.time);
    window.requestAnimationFrame(tick);
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      sfx.pauseMusic();
      return;
    }
    state.lastFrame = 0;
    state.accumulator = 0;
    sfx.unlock();
    if (state.mode === "playing") {
      sfx.playMusic({ fade: 350 });
    }
  }

  function init() {
    loadAllArt();
    resetHealthUI(false);
    layoutCanvas();

    dom.startBtn.addEventListener("click", beginRound);
    dom.restartBtn.addEventListener("click", beginRound);
    dom.controlRestartBtn.addEventListener("click", beginRound);
    dom.pauseRestartBtn.addEventListener("click", beginRound);
    dom.pauseBtn.addEventListener("click", pauseGame);
    dom.resumeBtn.addEventListener("click", resumeGame);
    dom.homeBtn.addEventListener("click", goHome);
    dom.pauseHomeBtn.addEventListener("click", goHome);
    dom.resultHomeBtn.addEventListener("click", goHome);
    window.addEventListener("resize", queueLayout);
    window.addEventListener("orientationchange", queueLayout);
    window.addEventListener("load", queueLayout);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(queueLayout).catch(() => {});
    }

    // Browsers only allow audio after a gesture, so prepare it on the first one.
    document.addEventListener(
      "pointerdown",
      () => {
        sfx.unlock();
      },
      { once: true, passive: true }
    );

    // If a mobile browser suspends music after a reload, the next tap resumes it.
    const retryMusic = () => sfx.resumeMusicIfNeeded();
    document.addEventListener("pointerdown", retryMusic, { passive: true });
    document.addEventListener("keydown", retryMusic);

    window.requestAnimationFrame(tick);
  }

  init();
})();
