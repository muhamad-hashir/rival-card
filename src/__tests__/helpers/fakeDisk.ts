// src/__tests__/helpers/fakeDisk.ts - Phone storage that works in Node. Import it before any app code.
const disk = new Map<string, string>();

require.cache[require.resolve('@react-native-async-storage/async-storage')] = {
  exports: {
    __esModule: true,
    default: {
      getItem: async (key: string) => disk.get(key) ?? null,
      setItem: async (key: string, value: string) => void disk.set(key, value),
      removeItem: async (key: string) => void disk.delete(key),
    },
  },
} as any;
