// src/__tests__/helpers/fakeRealtime.ts - The live connection between phones, inside one test
import { mock } from 'node:test';
import { supabase } from '../../services/supabase';

type Listener = { type: string; event: string; handler: (message: any) => void };

class FakeChannel {
  listeners: Listener[] = [];
  onStatus: ((status: string) => void) | null = null;
  isOpen = false;
  meta: any = null;

  constructor(private readonly live: FakeRealtime, readonly topic: string, readonly key: string) {}

  on(type: string, { event }: { event: string }, handler: Listener['handler']) {
    this.listeners.push({ type, event, handler });
    return this;
  }

  subscribe(onStatus: (status: string) => void) {
    this.onStatus = onStatus;
    if (!this.live.isOffline) this.live.later(() => this.open());
    return this;
  }

  private open() {
    if (this.isOpen || this.live.isRemoved(this)) return;
    if (this.live.isCutOff(this.key)) {
      this.live.later(() => this.open());
      return;
    }
    this.isOpen = true;
    this.onStatus?.('SUBSCRIBED');
  }

  emit(type: string, event: string, message: any) {
    if (!this.isOpen || this.live.isCutOff(this.key)) return;
    this.listeners.filter((l) => l.type === type && l.event === event).forEach((l) => l.handler(message));
  }

  async send({ event, payload }: { event: string; payload: unknown }, { timeout = 10_000 } = {}) {
    if (!this.isOpen) return 'error';
    if (this.live.isCutOff(this.key)) {
      await new Promise((resolve) => setTimeout(resolve, timeout));
      return 'timed out';
    }
    // Like on the real line: nobody shares an object with somebody else
    const text = JSON.stringify(payload);
    this.live.sent.push({ topic: this.topic, event });
    for (const other of this.live.others(this)) {
      this.live.later(() => other.emit('broadcast', event, { payload: JSON.parse(text) }));
    }
    return 'ok';
  }

  async track(meta: any) {
    this.meta = meta;
    this.live.syncPresence(this.topic);
    return 'ok';
  }

  async untrack() {
    this.leave();
    return 'ok';
  }

  leave() {
    if (!this.meta) return;
    const { meta } = this;
    this.meta = null;
    // Without internet the server does not hear about it, and still shows the player as online
    if (this.live.isCutOff(this.key)) this.live.ghosts.push({ topic: this.topic, meta: { ...meta, id: this.key } });
    else this.live.announceLeave(this.topic, this.key);
  }

  presenceState() {
    return this.live.presence(this.topic);
  }

  close(status = 'CLOSED') {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.leave();
    this.onStatus?.(status);
  }
}

export class FakeRealtime {
  channels: FakeChannel[] = [];
  ghosts: Array<{ topic: string; meta: any }> = [];
  sent: Array<{ topic: string; event: string }> = [];
  isOffline = false;
  /** Players without internet. Their phones do not know it. */
  private cutOff = new Set<string>();
  private mocks: Array<{ mock: { restore: () => void } }>;

  constructor(private readonly delayMs = 3) {
    this.mocks = [
      mock.method(supabase, 'channel', ((topic: string, options: any) => {
        const channel = new FakeChannel(this, topic, options?.config?.presence?.key ?? '');
        this.channels.push(channel);
        return channel;
      }) as any),
      mock.method(supabase, 'removeChannel', (async (channel: FakeChannel) => {
        this.channels = this.channels.filter((c) => c !== channel);
        channel.close();
        return 'ok';
      }) as any),
      mock.method(supabase.realtime, 'disconnect', (async () => 'ok') as any),
    ];
  }

  restore() {
    this.mocks.forEach((method) => method.mock.restore());
  }

  later(run: () => void) {
    setTimeout(run, this.delayMs + Math.random() * this.delayMs);
  }

  isRemoved(channel: FakeChannel) {
    return !this.channels.includes(channel);
  }

  isCutOff(key: string) {
    return this.cutOff.has(key);
  }

  loseInternet(key: string) {
    this.cutOff.add(key);
  }

  internetIsBack(key: string) {
    this.cutOff.delete(key);
  }

  /** About a minute later the server gives up the dead connection of a player. */
  serverNotices(topic: string, key: string) {
    this.ghosts = this.ghosts.filter((g) => g.topic !== topic || g.meta.id !== key);
    this.channels.filter((c) => c.topic === topic && c.key === key && this.isCutOff(key)).forEach((c) => (c.meta = null));
    this.announceLeave(topic, key);
  }

  announceLeave(topic: string, key: string) {
    for (const channel of this.channels.filter((c) => c.topic === topic && c.key !== key)) {
      this.later(() =>
        channel.emit('presence', 'leave', { key, currentPresences: this.presence(topic)[key] ?? [] })
      );
    }
    this.syncPresence(topic);
  }

  others(channel: FakeChannel) {
    return this.channels.filter((c) => c !== channel && c.topic === channel.topic && c.isOpen);
  }

  /** Somebody who still shows as online, but whose phone does not answer. */
  addGhost(topic: string, meta: any) {
    this.ghosts.push({ topic, meta });
  }

  presence(topic: string): Record<string, any[]> {
    const state: Record<string, any[]> = {};
    this.ghosts.filter((g) => g.topic === topic).forEach(({ meta }) => (state[meta.id] = [meta]));
    this.channels.filter((c) => c.topic === topic && c.meta).forEach((c) => (state[c.key] = [...(state[c.key] ?? []), c.meta]));
    return state;
  }

  syncPresence(topic: string) {
    for (const channel of this.channels.filter((c) => c.topic === topic)) {
      this.later(() => channel.emit('presence', 'sync', {}));
    }
  }
}
