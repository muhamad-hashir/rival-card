// src/services/accountItems.ts - Card backs, emotes and choices on this phone that belong to the player's account
import { DEFAULT_INVENTORY, shopService } from './shopService';
import { settingsService } from './settingsService';
import { safeStorage } from './supabase';
import { TUTORIAL_COMPLETED_KEY } from './tutorialService';
import { choiceToPlayOptions, createChoiceTimes, playOptionsToChoice } from '../utils/cloudMerge';
import type { AccountState, ChoiceKey, Choices, ChoiceTimes } from '../utils/cloudMerge';

/** For every choice: its value, what the phone shows for it, and when the player picked it. */
export const CHOICES_STORAGE_KEY = '@rivalcard:choices';
/** The account that finished the tutorial on this phone. Another account did not. */
export const TUTORIAL_ACCOUNT_KEY = '@rivalcard:tutorial_account';

type SavedChoice = { value: string; shown: string; at: number };
type AccountItems = Pick<AccountState, 'owned' | 'choices' | 'chosenAt' | 'tutorialDone'>;

async function readSavedChoices(): Promise<Partial<Record<ChoiceKey, SavedChoice>>> {
  try {
    return JSON.parse((await safeStorage.getItem(CHOICES_STORAGE_KEY)) ?? '{}');
  } catch {
    return {};
  }
}

async function readShownChoices(name: string, avatar: string): Promise<Choices> {
  const { equippedItems } = await shopService.getInventory();
  return {
    name,
    avatar,
    card_back: equippedItems.card_backs,
    emote: equippedItems.emotes,
    play: playOptionsToChoice(await settingsService.getSettings()),
  };
}

/** Finds choices that are different from the last time and gives them the time of now. */
async function readChoices(name: string, avatar: string): Promise<Pick<AccountItems, 'choices' | 'chosenAt'>> {
  const shown = await readShownChoices(name, avatar);
  const saved = await readSavedChoices();
  const next = {} as Record<ChoiceKey, SavedChoice>;
  const choices = {} as Choices;
  const chosenAt: ChoiceTimes = createChoiceTimes();
  let hasChanged = false;
  for (const key of Object.keys(shown) as ChoiceKey[]) {
    const known = saved[key];
    if (known && known.shown === shown[key]) {
      next[key] = known;
    } else {
      // The first time nobody knows when it was picked
      next[key] = { value: shown[key], shown: shown[key], at: known ? Date.now() : 0 };
      hasChanged = true;
    }
    choices[key] = next[key].value;
    chosenAt[key] = next[key].at;
  }
  if (hasChanged) await safeStorage.setItem(CHOICES_STORAGE_KEY, JSON.stringify(next));
  return { choices, chosenAt };
}

export async function readAccountItems(accountId: string, name: string, avatar: string): Promise<AccountItems> {
  const { ownedItemIds } = await shopService.getInventory();
  const [isTutorialDone, tutorialAccount] = await Promise.all([
    safeStorage.getItem(TUTORIAL_COMPLETED_KEY),
    safeStorage.getItem(TUTORIAL_ACCOUNT_KEY),
  ]);
  return {
    // Avatars are saved in their own column, and the classic card back is free
    owned: ownedItemIds.filter((id) => {
      const category = shopService.getItemById(id)?.category;
      return (category === 'card_backs' || category === 'emotes') && !DEFAULT_INVENTORY.ownedItemIds.includes(id);
    }),
    ...(await readChoices(name, avatar)),
    tutorialDone: isTutorialDone === 'true' && (!tutorialAccount || tutorialAccount === accountId),
  };
}

/** Puts the items and choices of an account on this phone. Never takes an owned item away. */
export async function applyAccountItems(accountId: string, state: AccountState): Promise<void> {
  const { choices, chosenAt } = state;
  await shopService.addAccountItems(state.owned, { card_backs: choices.card_back, emotes: choices.emote });

  const settings = await settingsService.getSettings();
  if (playOptionsToChoice(settings) !== choices.play) {
    await settingsService.updateSettings(choiceToPlayOptions(choices.play));
  }
  if (state.tutorialDone && (await safeStorage.getItem(TUTORIAL_COMPLETED_KEY)) !== 'true') {
    await safeStorage.setItem(TUTORIAL_COMPLETED_KEY, 'true');
    await safeStorage.setItem(TUTORIAL_ACCOUNT_KEY, accountId);
  }

  // A card back of a newer app version cannot be shown here. It stays the choice of the account.
  const shown = await readShownChoices(choices.name, choices.avatar);
  const saved = {} as Record<ChoiceKey, SavedChoice>;
  for (const key of Object.keys(shown) as ChoiceKey[]) {
    saved[key] = { value: choices[key], shown: shown[key], at: chosenAt[key] };
  }
  await safeStorage.setItem(CHOICES_STORAGE_KEY, JSON.stringify(saved));
}

/** Sign-out: the next player starts without the items. Settings and the finished tutorial stay on the phone. */
export async function removeAccountItems(accountId: string): Promise<void> {
  if (
    (await safeStorage.getItem(TUTORIAL_COMPLETED_KEY)) === 'true' &&
    !(await safeStorage.getItem(TUTORIAL_ACCOUNT_KEY))
  ) {
    await safeStorage.setItem(TUTORIAL_ACCOUNT_KEY, accountId);
  }
  await shopService.resetInventory();
  await safeStorage.removeItem(CHOICES_STORAGE_KEY);
}

export function watchAccountItems(onChange: () => void): () => void {
  const unsubscribeShop = shopService.subscribe(onChange);
  const unsubscribeSettings = settingsService.subscribe(onChange);
  return () => {
    unsubscribeShop();
    unsubscribeSettings();
  };
}
