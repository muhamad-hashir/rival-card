// scripts/store-screenshots.mjs - Draws the Google Play screenshots from the real app
//
//   node scripts/store-screenshots.mjs                 all pictures, into ~/Downloads/rival-card-store-screenshots
//   node scripts/store-screenshots.mjs --web <folder>  uses a finished `npx expo export -p web` folder
//   node scripts/store-screenshots.mjs --out <folder>  saves somewhere else
//
// The app itself knows nothing about this file. It is built for the web, opened in Chrome, and the demo names, cards
// and coins below are put in from outside. The live server is blocked, so a demo player never meets real players.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const OUT = option('--out') ?? path.join(os.homedir(), 'Downloads', 'rival-card-store-screenshots');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'rival-card-shots-'));

const WIDTH = 1920;
const HEIGHT = 1080;
const BAR_HEIGHT = 120;
/** Phones that exist: 16:9 for the plain pictures, 2:1 under the caption bar. Both 2.5 pixels per dp. */
const TABLE_SCALE = 2.5;
const UPRIGHT = { width: 400, height: 720 };

const SHOTS = [
  { file: '1-home', caption: 'Welcome to Rival Card' },
  { file: '2-choose', caption: 'Play online or against bots' },
  { file: '3-lobby', caption: 'Find a table for four' },
  { file: '4-your-turn', caption: 'Your turn!' },
  { file: '5-plus-four', caption: 'Hit them with a +4' },
  { file: '6-throw', caption: 'Throw a tomato at your rival' },
  { file: '7-win', caption: 'Win, level up, earn coins' },
  { file: '8-table', caption: 'Call RIVAL! before your last card' },
];

// ===========================================================================
// Demo data
// ===========================================================================

const ME = { nickname: 'Zain', avatarId: 'tiger', level: 11, currentXp: 1040, xpToNextLevel: 1100, coins: 1850, gems: 45 };
/** Left, top and right seat. */
const RIVALS = [
  { id: 'qm_bot_ali', name: 'Ali', avatarId: 'fox', level: 5 },
  { id: 'qm_bot_sara', name: 'Sara', avatarId: 'panda', level: 4 },
  { id: 'qm_bot_ahmed', name: 'Ahmed', avatarId: 'shield', level: 9 },
];
const STORAGE = {
  '@rivalcard:onboarding_completed': 'true',
  '@rivalcard:has_seen_tutorial_prompt': 'true',
  '@rivalcard:has_completed_tutorial': 'true',
  '@rivalcard:settings': JSON.stringify({
    sfxEnabled: true,
    bgmEnabled: true,
    hapticsEnabled: false,
    fastBots: false,
    autoPass: true,
    snowfallEnabled: false,
    throwablesEnabled: true,
  }),
  '@rivalcard:player_profile': JSON.stringify({
    ...ME,
    id: '3f2a3352-e5d7-4c11-9a52-0c8f7d1e2b34',
    unlockedAvatars: ['fox', 'bot', 'panda', 'shield', 'tiger'],
    stats: { gamesPlayed: 48, wins: 27, losses: 21, winStreak: 2, bestStreak: 6, rivalCalls: 31 },
    isGuest: true,
  }),
};

// ===========================================================================
// What runs inside the page
// ===========================================================================

/** A clock that can be stopped, so a picture can be taken in the middle of an animation. */
function installClock() {
  const real = { setTimeout: window.setTimeout.bind(window), raf: window.requestAnimationFrame.bind(window) };
  const RealDate = Date;
  const dateOffset = RealDate.now();
  const jobs = new Map();
  let now = 0;
  let nextId = 1;
  let isRunning = true;
  const add = (job) => (jobs.set(nextId, job), nextId++);
  const remove = (id) => void jobs.delete(id);
  window.setTimeout = (run, ms = 0, ...args) => add({ run: () => run(...args), at: now + Math.max(1, Number(ms) || 0) });
  window.setInterval = (run, ms = 0, ...args) => {
    const every = Math.max(4, Number(ms) || 0);
    return add({ run: () => run(...args), at: now + every, every });
  };
  window.requestAnimationFrame = (run) => add({ run: () => run(now), isFrame: true });
  window.clearTimeout = window.clearInterval = window.cancelAnimationFrame = remove;
  performance.now = () => now;
  window.Date = class extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(dateOffset + now);
      else super(...args);
    }
    static now() {
      return Math.floor(dateOffset + now);
    }
  };

  const advance = (ms) => {
    now += ms;
    const due = [...jobs].filter(([, job]) => job.isFrame || job.at <= now);
    due.sort(([, a], [, b]) => (a.isFrame ? now : a.at) - (b.isFrame ? now : b.at));
    for (const [id, job] of due) {
      if (!jobs.has(id)) continue;
      if (job.every) job.at = now + job.every;
      else jobs.delete(id);
      try {
        job.run();
      } catch (error) {
        real.setTimeout(() => {
          throw error;
        }, 0);
      }
    }
  };
  let last = 0;
  const drive = (time) => {
    if (isRunning) advance(Math.min(50, time - last || 16));
    last = time;
    real.raf(drive);
  };
  real.raf(drive);

  const settle = () => new Promise((resolve) => real.setTimeout(resolve, 0));
  window.demoClock = {
    stop: () => void (isRunning = false),
    tick: async (ms, step = 1000 / 60) => {
      for (let left = ms; left > 0.01; left -= step) {
        advance(Math.min(step, left));
        await settle();
        await settle();
      }
    },
  };
}

/** Reads and sets what the screens remember, through React itself. */
function installReach() {
  const fibers = function* () {
    const host = [...document.querySelectorAll('#root, #root *')].find((node) =>
      Object.keys(node).some((key) => key.startsWith('__reactContainer$'))
    );
    const key = Object.keys(host).find((name) => name.startsWith('__reactContainer$'));
    const stack = [host[key].stateNode.current];
    while (stack.length > 0) {
      const fiber = stack.pop();
      yield fiber;
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
  };
  const statesOf = (fiber) => {
    const states = [];
    if (fiber.tag !== 0 && fiber.tag !== 15 && fiber.tag !== 11) return states;
    for (let hook = fiber.memoizedState; hook && typeof hook === 'object' && 'next' in hook; hook = hook.next) {
      if (hook.queue?.dispatch) states.push({ value: hook.memoizedState, set: hook.queue.dispatch });
    }
    return states;
  };
  const find = (matches) => {
    for (const fiber of fibers()) {
      const states = statesOf(fiber);
      const index = states.findIndex(({ value }) => matches(value));
      if (index >= 0) return { states, index };
    }
    throw new Error('State not found');
  };
  const findMatch = () => find((value) => value && Array.isArray(value.discardPile) && Array.isArray(value.players));

  window.demo = {
    match: () => {
      const { states, index } = findMatch();
      return states[index].value;
    },
    setMatch: (change) => {
      const { states, index } = findMatch();
      states[index].set((state) => ({ ...state, ...change(state) }));
    },
    /** The emotes on the table are the 18th state after the match itself, see GameScreen. */
    showEmotes: (emotes) => {
      const { states, index } = findMatch();
      const { value, set } = states[index + 18];
      if (!Array.isArray(value)) throw new Error('GameScreen has changed: the emotes are somewhere else now');
      set(emotes);
    },
    /** A throw of somebody else in an online match, as if it came from the server. */
    receiveThrow: (from, to, item) => {
      const { states, index } = find((value) => value?.store?.receive && value.avatars);
      states[index].value.store.receive({ v: 1, id: 'demo_throw_1', item, from, to, ts: Date.now() });
    },
    setFoundPlayers: (players) => {
      const { states, index } = find((value) => Array.isArray(value) && value.length === 1 && value[0]?.name === players[0].name);
      states[index].set((found) => [found[0], ...players.slice(1)]);
    },
  };

  /** What a tap on a card in my hand does, for example "wild_draw4" or "red 7". */
  window.playCard = (name) => {
    const [value, color] = name.split(' ').reverse();
    for (const { memoizedProps } of fibers()) {
      const { card, onPlay } = memoizedProps ?? {};
      if (onPlay && card?.value === value && (!color || card.color === color)) return void onPlay(card);
    }
    throw new Error(`Not in my hand: ${name}`);
  };

  /** From here on it is a Quick Match against real players, `seconds` after its start. */
  window.playOnline = (seconds) =>
    window.demo.setMatch((state) => ({
      gameMode: 'multiplayer',
      matchStartedAt: Date.now() - seconds * 1000,
      players: state.players.map((player) => ({ ...player, isBot: false })),
    }));

  /** Lays the table with cards of this very deck. `hands`: mine, left, top, right. A card is "red 7" or "wild_draw4". */
  window.layTable = ({ hands, pile, activeColor, rivals, me, deckSize }) =>
    window.demo.setMatch((state) => {
      const all = [...state.deck, ...state.discardPile, ...state.players.flatMap(({ hand }) => hand)];
      const take = (name) => {
        const [color, value] = name.includes(' ') ? name.split(' ') : ['wild', name];
        const index = all.findIndex((card) => card.value === value && (value === color || color === 'wild' || card.color === color));
        if (index < 0) throw new Error(`No ${name} left in the deck`);
        return all.splice(index, 1)[0];
      };
      const discardPile = pile.map(take);
      const mine = hands[0].map(take);
      // Numbers only: a rival with a Shield or Mirror would first be asked to react to a +4
      const isNumber = (card) => /^\d$/.test(card.value);
      const takeNumber = () => all.splice(all.findIndex(isNumber), 1)[0];
      const others = hands.slice(1).map((count) => Array.from({ length: count }, takeNumber));
      const seat = state.players.find((player) => !rivals.some(({ id }) => id === player.id) && !player.isBot);
      const clean = { isMuted: false, mutedRoundsRemaining: 0, hasDeclaredRival: false };
      const top = discardPile[discardPile.length - 1];
      return {
        players: [
          { ...seat, ...clean, name: me, hand: mine },
          ...rivals.map((rival, index) => ({
            ...rival,
            ...clean,
            isBot: state.gameMode === 'vs_bot',
            countsTowardCareerStats: true,
            hand: others[index],
          })),
        ],
        deck: all.slice(0, deckSize ?? all.length),
        discardPile: [...all.slice(deckSize ?? all.length), ...discardPile],
        activeColor: activeColor ?? top.color,
        currentTurnIndex: 0,
        direction: 1,
        hasDrawnThisTurn: false,
        drawnCard: null,
        pendingDrawCount: 0,
        pendingDefense: null,
        pendingColorChoice: false,
        pendingWildCard: null,
        lastDefenseBanner: null,
        isGameOver: false,
        winner: null,
        turnCount: state.turnCount + 1,
      };
    });
}

// ===========================================================================
// Chrome
// ===========================================================================

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function startServer(folder) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg' };
  const server = http.createServer((request, response) => {
    const file = path.normalize(path.join(folder, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
    const isFile = file.startsWith(folder) && fs.existsSync(file) && fs.statSync(file).isFile();
    const served = isFile ? file : path.join(folder, 'index.html');
    response.setHeader('content-type', types[path.extname(served)] ?? 'application/octet-stream');
    fs.createReadStream(served).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const chromes = [];

/** One Chrome for every page, because Chrome slows down pages in the background. */
async function startChrome() {
  const profile = path.join(WORK, `chrome-${chromes.length}`);
  const chrome = spawn(
    process.env.CHROME ?? 'google-chrome',
    [
      '--headless=new',
      '--hide-scrollbars',
      '--mute-audio',
      '--force-color-profile=srgb',
      // Only this computer can be reached, so the demo never touches the live server
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  chromes.push(chrome);
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await wait(100);
  await wait(100);
  return fs.readFileSync(portFile, 'utf8').split('\n')[0];
}

async function openPage({ width, height, scale }) {
  const port = await startChrome();
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = targets.find(({ type }) => type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  const answers = new Map();
  const errors = [];
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      answers.get(message.id)(message);
      answers.delete(message.id);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const { exceptionDetails } = message.params;
      errors.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
  };
  const send = async (method, params = {}) => {
    const id = ++lastId;
    const { result, error } = await new Promise((resolve) => {
      answers.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  };
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) {
      const messages = [exceptionDetails.exception?.description ?? exceptionDetails.text, ...errors];
      throw new Error(messages.join('\n'));
    }
    return result.value;
  };
  const call = (name, ...args) => run(`${name}(${args.map((arg) => JSON.stringify(arg)).join(',')})`);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });

  const find = (target) =>
    run(`(() => {
      const target = ${JSON.stringify(target)};
      const nodes = target.startsWith('text:')
        ? [...document.querySelectorAll('*')].filter((n) => !n.children.length && n.textContent.trim() === target.slice(5))
        : [...document.querySelectorAll(target)];
      const box = nodes.map((n) => n.getBoundingClientRect()).filter((b) => b.width && b.height).pop();
      return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    })()`);
  const tick = (ms, step) => call('demoClock.tick', ms, step);
  const page = {
    errors,
    run,
    call,
    tick,
    find,
    async open(url, storage = {}) {
      const setUp = `(${installClock})(); (${installReach})();
        for (const [key, value] of Object.entries(${JSON.stringify(storage)})) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        const realFetch = window.fetch;
        window.fetch = (url, options) => String(url).includes('generate_204') ? Promise.resolve(new Response(null, { status: 200 })) : realFetch(url, options);`;
      const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: setUp });
      await send('Page.navigate', { url });
      return () => send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    },
    async waitFor(target, tries = 80) {
      for (let i = 0; i < tries; i++) {
        const place = await find(target);
        if (place) return place;
        await wait(150);
      }
      throw new Error(`Not on screen: ${target}`);
    },
    /** With a stopped clock, time only goes on between the press and the release. */
    async tap(target) {
      const { x, y } = typeof target === 'string' ? await page.waitFor(target, 10) : target;
      const press = (type) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await press('mousePressed');
      await tick(50);
      await press('mouseReleased');
      await tick(50);
    },
    async shoot(file) {
      await run(`Promise.all([...document.images].map((image) => image.decode().catch(() => {}))).then(() => document.fonts.ready).then(() => true)`);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    show: (html) => send('Page.getFrameTree').then(({ frameTree }) => send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })),
  };
  return page;
}

// ===========================================================================
// The story
// ===========================================================================

async function openHome(url, size) {
  const page = await openPage(size);
  await page.open(url, STORAGE);
  await page.waitFor('[aria-label="Play Online"]');
  await wait(1200);
  await page.run('demoClock.stop()');
  await page.tick(2000);
  return page;
}

/** Pictures 1 and 2: the home screen, which phones always show upright, and the page behind it for the sides. */
async function shootHome(url, height, folder) {
  const upright = await openHome(url, { ...UPRIGHT, scale: height / UPRIGHT.height });
  await upright.shoot(path.join(folder, 'home.png'));
  await upright.tap('[aria-label="Play Online"]');
  await upright.tick(900);
  await upright.shoot(path.join(folder, 'online.png'));
  await upright.tap('[data-testid="lobby-close-btn"]');
  await upright.tick(600);
  await upright.tap('[aria-label="Play with Bot"]');
  await upright.tick(900);
  await upright.tap('[data-testid="bot-option-3"]');
  await upright.tick(600);
  await upright.shoot(path.join(folder, 'bots.png'));

  // Only the comic page, without anything that stands on it
  const wide = await openHome(url, { width: WIDTH / TABLE_SCALE, height: height / TABLE_SCALE, scale: TABLE_SCALE });
  await wide.run(`(() => {
    const page = [...document.images].find(({ src }) => src.includes('bg-suits'));
    let node = page;
    while (node.parentElement.children.length < 2 || !node.parentElement.textContent) node = node.parentElement;
    const stays = [node, node.nextElementSibling];
    for (const other of node.parentElement.children) if (!stays.includes(other)) other.style.display = 'none';
  })()`);
  await wide.shoot(path.join(folder, 'page.png'));
  return [...upright.errors, ...wide.errors];
}

/** Pictures 3 to 8, in one match from the first deal to the win. */
async function shootMatch(url, height, folder) {
  const size = { width: WIDTH / TABLE_SCALE, height: height / TABLE_SCALE, scale: TABLE_SCALE };
  const page = await openHome(url, size);
  const shoot = (name) => page.shoot(path.join(folder, `${name}.png`));
  const layTable = (table) => page.call('layTable', { rivals: RIVALS, me: ME.nickname, ...table });

  // Quick Match: nobody else is there, so after 6 seconds the match starts with bots, as in the real app
  await page.tap('[aria-label="Play Online"]');
  await page.tick(900);
  await page.tap('[data-testid="find-match-btn"]');
  await page.tick(6500, 50);
  await page.tick(1200);

  await layTable({
    hands: [['blue 5', 'yellow 9', 'red 7', 'red skip', 'green 4', 'wild_draw4', 'red reverse'], 7, 7, 7],
    pile: ['red 4'],
  });
  await page.tick(5500);
  await shoot('4-your-turn');

  // A tap on the +4, then a colour
  await page.call('playCard', 'wild_draw4');
  await page.tick(500);
  await page.tap('[data-testid="color-picker-btn-green"]');
  await page.tick(420);
  await shoot('5-plus-four');

  // An online match: Sara hits Ali with a tomato while I choose what to throw at him
  await layTable({
    hands: [['yellow 1', 'green 6', 'green 3', 'green skip', 'wild'], 5, 4, 6],
    pile: ['red 2', 'red 9', 'blue 9', 'green 9'],
    deckSize: 58,
  });
  await page.call('playOnline', 62);
  await page.tick(1500);
  await page.tap('text:Ali');
  await page.tick(300);
  await page.tap('[data-testid="throw-plus-button"]');
  await page.tick(300);
  await page.call('demo.receiveThrow', RIVALS[1].id, RIVALS[0].id, 'tomato');
  await page.tick(900);
  await shoot('6-throw');
  await page.tick(9000, 50);

  // The full table, two cards left
  await layTable({
    hands: [['red 7', 'wild_draw4'], 5, 3, 6],
    pile: ['green 9', 'green 2', 'red 2', 'red skip'],
    deckSize: 41,
  });
  await page.call('playOnline', 95);
  await page.tick(2500);
  await page.call('demo.showEmotes', [
    { id: 'demo', emoji: '\u{1F602}', senderId: RIVALS[1].id, senderName: RIVALS[1].name, senderAvatarId: RIVALS[1].avatarId, timestamp: 0 },
  ]);
  await page.tick(600);
  await shoot('8-table');
  await page.call('demo.showEmotes', []);

  // The last card wins, and the app itself works out the rewards
  await layTable({ hands: [['red 7'], 3, 2, 4], pile: ['red 2', 'red 5'], deckSize: 30 });
  await page.call('playOnline', 131);
  await page.tick(1500);
  await page.call('playCard', 'red 7');
  await page.tick(4500, 50);
  await page.tap('text:Continue');
  await page.tick(620);
  await shoot('7-win');

  // After an online match "Play Again" looks for a new table, and here the lobby is wide
  await page.tick(2000, 50);
  await page.tap('text:Play Again');
  await page.tick(3000, 50);
  await page.call('demo.setFoundPlayers', [{ name: ME.nickname }, RIVALS[1], RIVALS[0]]);
  await page.tick(1200);
  await shoot('3-lobby');
  return page.errors;
}

// ===========================================================================

const toUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;

/** Puts the parts of one set together: two upright screens on the comic page, and the caption bar. */
async function assemble(folder, out, hasCaptions) {
  const page = await openPage({ width: WIDTH, height: HEIGHT, scale: 1 });
  const image = (name) => toUrl(path.join(folder, `${name}.png`), 'image/png');
  const uprightScreens = { '1-home': ['home'], '2-choose': ['online', 'bots'] };
  const font = toUrl(path.join(PROJECT, 'node_modules/@expo-google-fonts/lilita-one/400Regular/LilitaOne_400Regular.ttf'), 'font/ttf');
  fs.mkdirSync(out, { recursive: true });
  for (const { file, caption } of SHOTS) {
    const screens = uprightScreens[file];
    await page.show(`<!doctype html><style>
      @font-face { font-family: Lilita; src: url(${font}); }
      * { margin: 0; box-sizing: border-box; }
      body { width: ${WIDTH}px; height: ${HEIGHT}px; display: flex; flex-direction: column; overflow: hidden; }
      .bar { height: ${BAR_HEIGHT}px; flex: none; background: #14234B; border-bottom: 8px solid #FFC629; color: #FFF8ED;
        font: 64px/112px Lilita; text-align: center; letter-spacing: 1px; }
      .app { flex: 1; min-height: 0; display: flex; justify-content: center; gap: 120px; background-size: 100% 100%; }
      .upright { height: 100%; box-shadow: 0 0 44px rgba(20, 35, 75, .45); }
    </style>
    ${hasCaptions ? `<div class="bar">${caption}</div>` : ''}
    <div class="app" style="background-image: url(${image(screens ? 'page' : file)})">
      ${(screens ?? []).map((name) => `<img class="upright" src="${image(name)}">`).join('')}
    </div>`);
    await wait(150);
    await page.shoot(path.join(out, `${file}.png`));
  }
}

async function main() {
  let web = option('--web');
  if (!web) {
    web = path.join(WORK, 'web');
    const { status } = spawnSync('npx', ['expo', 'export', '-p', 'web', '--output-dir', web], { cwd: PROJECT, stdio: 'inherit' });
    if (status !== 0) throw new Error('The web version could not be built');
  }
  const server = await startServer(path.resolve(web));
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    for (const set of ['plain', 'captioned']) {
      const hasCaptions = set === 'captioned';
      const parts = path.join(WORK, set);
      fs.mkdirSync(parts, { recursive: true });
      const height = hasCaptions ? HEIGHT - BAR_HEIGHT : HEIGHT;
      const errors = (await Promise.all([shootHome(url, height, parts), shootMatch(url, height, parts)])).flat();
      if (errors.length > 0) throw new Error(`The app reported errors:\n${errors.join('\n')}`);
      await assemble(parts, path.join(OUT, set), hasCaptions);
      chromes.forEach((chrome) => chrome.kill());
      console.log(`${set}: ${SHOTS.length} pictures in ${path.join(OUT, set)}`);
    }
  } finally {
    chromes.forEach((chrome) => chrome.kill());
    server.close();
    await wait(500);
    fs.rmSync(WORK, { recursive: true, force: true });
  }
}

await main();
process.exit(0);
