// src/constants/playLicenseKey.ts - The key that proves a purchase receipt really comes from Google Play
//
// Paste it on one line from: Play Console > Rival Card > Monetize with Play > Monetization setup > Licensing.
// It starts with "MIIB". It is a public key, so it is safe in the code: it can check receipts, not make them.
// Without it the store stays closed ("Coming Soon"), and a production build stops with an error.
export const PLAY_LICENSE_KEY: string = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAo4/qr1EOb5PudsajtMmqnod02DmPkRo5C1oJHiV008FUvMNga7g9Zcbb7nu/1gF8/LXvYDWWoMLtL6QdQOZmOSD0pPn8CTlUHENdhM/p7xVOERkufueQzLfEUx9rJJnafB2n2zM0UXDXCarHapRmGZIF2Iq7wwU7dFQyRrbECd+qI0Z2iYSTcuEwL1IbkYG9Q1UT2ZTpvcx4bxl1FWRY+AqZ9WoSvrgi/uAzZoyljnxHvuVflL9guw949wZsZqLI6SuMNGpCee/NEhU0SqWdB7oszhBnM9PG2v1gmOGVCs4fJNtdHGDOpx79M7BmVZ0e6/3x3cohx3dQnRsQjkInjQIDAQAB';
