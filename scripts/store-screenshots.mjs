// scripts/store-screenshots.mjs - Draws the Google Play screenshots from the real app
//
//   node scripts/store-screenshots.mjs                 all pictures, into ~/Downloads/rival-card-store-screenshots
//   node scripts/store-screenshots.mjs --web <folder>  uses a finished `npx expo export -p web` folder
//   node scripts/store-screenshots.mjs --out <folder>  saves somewhere else
//   node scripts/store-screenshots.mjs --set captioned draws only this set (plain or captioned)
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
const BAR_HEIGHT = 190;
/** A phone 704 dp wide: small enough for big cards, wide enough for a long name beside the match clock. */
const TABLE_WIDTH = 704;
/** For the first picture, where the big cards need room between the top seat and the hand. */
const WIDE_TABLE_WIDTH = 800;
const UPRIGHT = { width: 400, height: 720 };

/** `*word*` is written in yellow. */
const SHOTS = [
  { file: '1-special-cards', caption: 'SWAP • MUTE • SHIELD • MIRROR', line: 'cards that change the game' },
  { file: '2-mirror', caption: '*MIRROR* sends the +4 back!' },
  { file: '3-table', caption: '4 players. Call *RIVAL!*' },
  { file: '4-shield', caption: '*SHIELD* blocks the +4!' },
  { file: '5-mute', caption: '*MUTE* a rival, skip their turn!' },
  { file: '6-throw', caption: 'Throw *tomatoes* at your rivals!' },
  { file: '7-win', caption: 'Win. *Level up.* Earn coins.' },
  { file: '8-modes', caption: 'Play *online*, with friends or bots' },
];

// ===========================================================================
// Demo data
// ===========================================================================

const ME = { nickname: 'Hashir', avatarId: 'cyber_samurai', level: 11, currentXp: 1040, xpToNextLevel: 1100, coins: 1850, gems: 45 };
/** Left, top and right seat. */
const RIVALS = [
  { id: 'qm_bot_meerab', name: 'Meerab', avatarId: 'fox', level: 5 },
  { id: 'qm_bot_muneeba', name: 'Muneeba', avatarId: 'panda', level: 4 },
  { id: 'qm_bot_zarrar', name: 'Zarrar', avatarId: 'shield', level: 9 },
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
    unlockedAvatars: ['fox', 'bot', 'panda', 'shield', 'tiger', 'cyber_samurai'],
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
    /** Bots send emotes by chance. High numbers keep them quiet, so both sets show the same ones. */
    calm: () => {
      const { random } = Math;
      Math.random = () => 0.97 + random() * 0.029;
    },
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
  };

  /**
   * The corner icons of the cards have a shadow but no background. Phones draw no shadow then, but Chrome draws one
   * around the empty box, which looks like a square behind the icon.
   */
  window.hideCornerBoxes = () => {
    for (const node of document.querySelectorAll('#root *')) {
      const { boxShadow, backgroundColor } = getComputedStyle(node);
      if (backgroundColor === 'rgba(0, 0, 0, 0)' && boxShadow.endsWith(' 0.5px 1px 1.5px 0px')) node.style.setProperty('box-shadow', 'none', 'important');
    }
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

  /**
   * Lays the table with cards of this very deck. `hands`: mine, left, top, right. A card is "red 7" or "wild_draw4".
   * `turn`, `caller`: the seat that plays, and the one that has called RIVAL!. `attack`: a +4 that is coming at me.
   */
  window.layTable = ({ hands, pile, activeColor, rivals, me, deckSize, turn = 0, attack = null, caller }) =>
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
            hasDeclaredRival: index + 1 === caller,
          })),
        ],
        deck: all.slice(0, deckSize ?? all.length),
        discardPile: [...all.slice(deckSize ?? all.length), ...discardPile],
        activeColor: activeColor ?? top.color,
        currentTurnIndex: turn,
        direction: 1,
        hasDrawnThisTurn: false,
        drawnCard: null,
        pendingDrawCount: 0,
        pendingDefense: attack && {
          ...attack,
          targetIndex: 0,
          originalTargetIndex: 0,
          mirrorBounceCount: 0,
          pairCount: 1,
          expiresAt: Date.now() + 6000,
          defenseEventId: `demo-${Date.now()}`,
        },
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
  const profile = fs.mkdtempSync(path.join(WORK, 'chrome-'));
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
  const resize = (size) =>
    send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: size.scale, mobile: false });
  await resize({ width, height, scale });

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
    resize,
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
    /** `clip`: only this part of the screen, drawn larger instead of blown up. */
    async shoot(file, clip) {
      await run('window.hideCornerBoxes?.()');
      await run(`Promise.all([...document.images].map((image) => image.decode().catch(() => {}))).then(() => document.fonts.ready).then(() => true)`);
      const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) });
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

/** Picture 8: the home screen, which phones always show upright, with both of its windows, and the page behind it. */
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
  const wide = await openHome(url, { width: WIDTH / 2.5, height: Math.ceil(height / 2.5), scale: 2.5 });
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

/** Pictures 1 to 7, in one match from the first deal to the win. */
async function shootMatch(url, height, folder) {
  const phone = (width, dpHeight = (height * width) / WIDTH) => ({ width, height: Math.ceil(dpHeight), scale: WIDTH / width });
  const page = await openHome(url, phone(WIDE_TABLE_WIDTH));
  const shoot = (name, clip) => page.shoot(path.join(folder, `${name}.png`), clip);
  /** A part of the screen in the shape of the picture. */
  const part = (x, y, width) => ({ x, y, width, height: (height * width) / WIDTH, scale: TABLE_WIDTH / width });
  const layTable = (table) => page.call('layTable', { rivals: RIVALS, me: ME.nickname, ...table });
  const showEmote = ({ id, name, avatarId }, emoji) =>
    page.call('demo.showEmotes', [{ id: `demo-${id}`, emoji, senderId: id, senderName: name, senderAvatarId: avatarId, timestamp: 0 }]);
  const attack = { attackerIndex: 3, attackType: 'wild_draw4', drawPenalty: 4 };

  // Quick Match: nobody else is there, so after 6 seconds the match starts with bots, as in the real app
  await page.tap('[aria-label="Play Online"]');
  await page.tick(900);
  await page.tap('[data-testid="find-match-btn"]');
  await page.tick(6500, 50);
  await page.tick(1200);
  await page.run('demoClock.calm()');

  await layTable({ hands: [['rival_swap', 'mute', 'shield', 'mirror'], 5, 4, 6], pile: ['blue 2', 'red 9'], deckSize: 60 });
  await page.tick(5500, 30);
  await shoot('1-special-cards');
  await page.resize(phone(TABLE_WIDTH));

  // Zarrar attacks with a +4, and I tap the real buttons: first Mirror, later Shield
  await layTable({ hands: [['green 7', 'green skip', 'shield', 'mirror', 'green 2'], 5, 4, 3], pile: ['red 9', 'wild_draw4'], activeColor: 'green', deckSize: 50, turn: 3, attack });
  await page.tick(500);
  await page.tap('[aria-label="Use Mirror"]');
  await page.tick(350);
  await shoot('2-mirror');
  await page.tick(4000, 30);

  await layTable({ hands: [['blue 8', 'blue reverse', 'mirror', 'shield', 'blue 4'], 6, 5, 3], pile: ['yellow 6', 'wild_draw4'], activeColor: 'blue', deckSize: 46, turn: 3, attack });
  await page.tick(500);
  await page.tap('[aria-label="Use Shield"]');
  await page.tick(350);
  await shoot('4-shield');
  await page.tick(4000, 30);

  // I play Mute: the next one in line loses the turn. Drawn on a higher phone, because only the left part is shown
  await page.resize(phone(TABLE_WIDTH, 480));
  await layTable({ hands: [['green 7', 'green skip', 'mute', 'green 2', 'green 5'], 5, 3, 6], pile: ['blue 3', 'green 9'], deckSize: 42 });
  await page.tick(1200, 30);
  await page.call('playCard', 'mute');
  await page.tick(500);
  await page.tap('[data-testid="color-picker-btn-red"]');
  await page.tick(420);
  await shoot('5-mute', part(0, 112, 460));
  await page.tick(600);
  await page.resize(phone(TABLE_WIDTH));

  // My own tomato on its way to Meerab
  await layTable({ hands: [['green 7', 'green skip', 'shield', 'green 2'], 5, 4, 6], pile: ['blue 3', 'green 9'], deckSize: 38 });
  await page.tick(1200, 30);
  await showEmote(RIVALS[0], '\u{1F631}');
  await page.tick(600);
  await page.tap(`text:${RIVALS[0].name}`);
  await page.tick(300);
  await page.tap('[data-testid="throw-plus-button"]');
  await page.tick(400);
  await page.tap('[data-testid="throw-item-tomato"]');
  await page.tick(260);
  await shoot('6-throw');
  await page.call('demo.showEmotes', []);
  await page.tick(9000, 50);

  // Zarrar played Swap: Muneeba's last card for all of Zarrar's, and the app calls RIVAL! for whoever gets one card
  const mine = ['red 7', 'rival_swap'];
  await layTable({ hands: [mine, 5, 1, 7], pile: ['green 2', 'blue 2'], deckSize: 34 });
  await page.tick(2500, 30);
  await showEmote(RIVALS[1], '\u{1F602}');
  await page.tick(500);
  await layTable({ hands: [mine, 5, 6, 1], pile: ['green 2', 'blue 2', 'rival_swap'], activeColor: 'red', deckSize: 34, caller: 3 });
  await page.tick(420);
  await shoot('3-table');
  await page.call('demo.showEmotes', []);
  await page.tick(3000, 50);

  // The last card wins, and the app itself works out the rewards
  // Under the caption only the window itself is shown, without half a name below it
  const winHeight = height < HEIGHT ? 440 : (HEIGHT * TABLE_WIDTH) / WIDTH;
  await page.resize(phone(TABLE_WIDTH, winHeight));
  await layTable({ hands: [['red 7'], 3, 2, 4], pile: ['red 2', 'red 5'], deckSize: 30 });
  await page.call('playOnline', 131);
  await page.tick(1500);
  await page.call('playCard', 'red 7');
  await page.tick(4500, 50);
  await page.tap('text:Continue');
  await page.tick(620);
  await shoot('7-win', part(0, (winHeight - (height * TABLE_WIDTH) / WIDTH) / 2, TABLE_WIDTH));
  return page.errors;
}

// ===========================================================================

const toUrl = (file, type) => `data:${type};base64,${fs.readFileSync(file).toString('base64')}`;

/** The window's picture of Swap has blue squares in its corners. These are the white arrows it has in a match. */
const SWAP_CORNERS = '<i>&#984289;</i><i>&#984289;</i>';

/** Puts the parts of one set together: the big cards, the three upright screens on the comic page, and the caption. */
async function assemble(folder, out, hasCaptions) {
  const page = await openPage({ width: WIDTH, height: HEIGHT, scale: 1 });
  const image = (name) => toUrl(path.join(folder, `${name}.png`), 'image/png');
  // The pictures of the app's own Special Cards window
  const cards = ['swap', 'mute', 'shield', 'mirror'].map((name) => toUrl(path.join(PROJECT, 'card-previews', `card-${name}.png`), 'image/png'));
  const extras = {
    '1-special-cards': `<div class="fan">${cards.map((card, index) => `<div class="card"><img src="${card}">${index === 0 ? SWAP_CORNERS : ''}</div>`).join('')}</div>`,
    '8-modes': ['home', 'online', 'bots'].map((name) => `<img class="upright" src="${image(name)}">`).join(''),
  };
  const icons = toUrl(
    path.join(PROJECT, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialCommunityIcons.ttf'),
    'font/ttf'
  );
  const font = toUrl(path.join(PROJECT, 'node_modules/@expo-google-fonts/lilita-one/400Regular/LilitaOne_400Regular.ttf'), 'font/ttf');
  fs.mkdirSync(out, { recursive: true });
  for (const name of fs.readdirSync(out)) if (/^\d-[a-z0-9-]+\.png$/.test(name)) fs.rmSync(path.join(out, name));
  for (const { file, caption, line } of SHOTS) {
    await page.show(`<!doctype html><style>
      @font-face { font-family: Lilita; src: url(${font}); }
      @font-face { font-family: Icons; src: url(${icons}); }
      * { margin: 0; box-sizing: border-box; }
      body { width: ${WIDTH}px; height: ${HEIGHT}px; display: flex; flex-direction: column; overflow: hidden; }
      .bar { position: relative; z-index: 1; height: ${BAR_HEIGHT}px; flex: none; display: flex; flex-direction: column; align-items: center; justify-content: center;
        background: radial-gradient(ellipse 46% 130% at 50% 50%, rgba(255, 255, 255, .28), transparent), linear-gradient(100deg, #5B21B6, #C026D3 48%, #F97316);
        border-bottom: 9px solid #FFC629; box-shadow: 0 0 46px 6px rgba(255, 198, 41, .75); }
      .bar span { white-space: nowrap; font-family: Lilita; color: #fff; -webkit-text-stroke: 18px #1B1140; paint-order: stroke fill; letter-spacing: 2px; }
      .bar .big { font-size: ${line ? 104 : 122}px; line-height: ${line ? 100 : 130}px; }
      .bar .small { font-size: 62px; line-height: 64px; -webkit-text-stroke-width: 12px; color: #FFE45C; }
      .bar b { font-weight: 400; color: #FFE45C; }
      .app { position: relative; flex: 1; min-height: 0; display: flex; justify-content: space-evenly; background-size: 100% auto; }
      .upright { height: 100%; box-shadow: 0 0 44px rgba(20, 35, 75, .5); }
      .fan { position: absolute; left: 0; right: 0; top: ${hasCaptions ? 208 : 286}px; display: flex; justify-content: center; }
      .fan::before { content: ''; position: absolute; inset: -60px 260px; background: radial-gradient(closest-side, rgba(255, 214, 92, .95), rgba(255, 140, 50, .5) 55%, transparent); }
      .card { --dot: ${(hasCaptions ? 440 : 490) / 580}px; position: relative; height: calc(580 * var(--dot)); margin: 0 ${hasCaptions ? -4 : -10}px; filter: drop-shadow(0 12px 16px rgba(20, 15, 50, .6)); }
      .card img { display: block; height: 100%; }
      .card i { position: absolute; width: calc(65 * var(--dot)); height: calc(65 * var(--dot)); background: #1E293B; color: #fff;
        font: normal calc(58 * var(--dot))/calc(65 * var(--dot)) Icons; text-align: center; }
      .card i:nth-of-type(1) { left: calc(63 * var(--dot)); top: calc(55 * var(--dot)); }
      .card i:nth-of-type(2) { left: calc(292 * var(--dot)); top: calc(460 * var(--dot)); transform: rotate(180deg); }
      .card:nth-child(1) { transform: rotate(-7deg) translateY(14px); }
      .card:nth-child(2) { transform: rotate(-2deg) translateY(-4px); }
      .card:nth-child(3) { transform: rotate(2deg) translateY(-4px); }
      .card:nth-child(4) { transform: rotate(7deg) translateY(14px); }
    </style>
    ${hasCaptions ? `<div class="bar"><span class="big">${caption.replace(/\*(.+?)\*/g, '<b>$1</b>')}</span>${line ? `<span class="small">${line}</span>` : ''}</div>` : ''}
    <div class="app" style="background-image: url(${image(file === '8-modes' ? 'page' : file)})">${extras[file] ?? ''}</div>`);
    await wait(200);
    const widest = await page.run(`document.fonts.ready.then(() => Math.max(0, ...[...document.querySelectorAll('.bar span')].map((text) => text.getBoundingClientRect().width)))`);
    if (widest > WIDTH - 80) throw new Error(`The caption of ${file} is too long: ${Math.round(widest)} pixels`);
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
    for (const set of option('--set')?.split(',') ?? ['plain', 'captioned']) {
      const hasCaptions = set === 'captioned';
      const parts = path.join(WORK, set);
      fs.mkdirSync(parts, { recursive: true });
      const height = hasCaptions ? HEIGHT - BAR_HEIGHT : HEIGHT;
      const errors = (await Promise.all([shootHome(url, height, parts), shootMatch(url, height, parts)])).flat();
      if (errors.length > 0) throw new Error(`The app reported errors:\n${errors.join('\n')}`);
      await assemble(parts, path.join(OUT, set), hasCaptions);
      chromes.splice(0).forEach((chrome) => chrome.kill());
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
