// src/__tests__/playReceipt.test.ts - Only receipts signed by Google Play are believed
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createSign, generateKeyPairSync, privateEncrypt, constants, type KeyObject } from 'node:crypto';
import { isPlayLicenseKey, readPlayReceipt } from '../utils/playReceipt';

const makeKeys = (modulusLength = 2048) => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength });
  return { privateKey, license: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
};
const sign = (text: string, key: KeyObject, hash = 'RSA-SHA1') => createSign(hash).update(text).sign(key, 'base64');

const google = makeKeys();
const attacker = makeKeys();
const receipt = (changes: Record<string, unknown> = {}) =>
  JSON.stringify({
    orderId: 'GPA.1234-5678',
    packageName: 'com.hashir.rivalcard',
    productId: 'rivalcard_avatar_robo_king',
    purchaseTime: 1766600000000,
    purchaseState: 0,
    purchaseToken: 'token-1',
    ...changes,
  });

describe('Google Play receipts', () => {
  test('a receipt signed by Google is read, whatever its length or letters', () => {
    assert.deepEqual(readPlayReceipt(receipt(), sign(receipt(), google.privateKey), google.license), {
      packageName: 'com.hashir.rivalcard',
      productIds: ['rivalcard_avatar_robo_king'],
      transactionKey: 'GPA.1234-5678',
      purchaseKey: createHash('sha1').update('token-1').digest('hex').slice(0, 20),
      buyerId: null,
      isPending: false,
    });
    // Every length around the 64 byte blocks of the hash, and letters of 2, 3 and 4 bytes
    for (let extra = 0; extra < 130; extra++) {
      const text = receipt({ note: 'x'.repeat(extra) + (extra % 3 === 0 ? 'é漢🂡' : '') });
      assert.ok(readPlayReceipt(text, sign(text, google.privateKey), google.license), `length ${text.length}`);
    }
    const big = makeKeys(4096);
    assert.ok(readPlayReceipt(receipt(), sign(receipt(), big.privateKey), big.license));
  });

  test('a made up, changed or wrongly signed receipt is refused', () => {
    const good = sign(receipt(), google.privateKey);
    const flipped = Buffer.from(good, 'base64');
    flipped[100] ^= 1;
    const refused: [string, string | null | undefined, string | null | undefined][] = [
      ['no receipt', undefined, undefined],
      ['no signature', receipt(), null],
      ['empty signature', receipt(), ''],
      ['not a signature', receipt(), 'lucky patcher'],
      ['short signature', receipt(), 'AAAA'],
      ['all zeros', receipt(), Buffer.alloc(256).toString('base64')],
      ['all ones', receipt(), Buffer.alloc(256, 255).toString('base64')],
      ['one bit changed', receipt(), flipped.toString('base64')],
      ['another product', receipt({ productId: 'rivalcard_gems_130' }), good],
      ['a space added', `${receipt()} `, good],
      ['signed by someone else', receipt(), sign(receipt(), attacker.privateKey)],
      ['signed with another hash', receipt(), sign(receipt(), google.privateKey, 'RSA-SHA256')],
      ['not JSON', 'hello', sign('hello', google.privateKey)],
      ['nothing to recognise it by', '{}', sign('{}', google.privateKey)],
    ];
    for (const [name, text, signature] of refused) {
      assert.equal(readPlayReceipt(text, signature, google.license), null, name);
    }
  });

  test('extra bytes hidden in the padding are refused', () => {
    const hash = createHash('sha1').update(receipt()).digest('hex');
    const ending = `003021300906052b0e03021a05000414${hash}`;
    const forge = (hex: string) =>
      privateEncrypt({ key: google.privateKey, padding: constants.RSA_NO_PADDING }, Buffer.from(hex, 'hex')).toString('base64');
    const proper = `0001${ending.padStart(508, 'f')}`;
    assert.ok(readPlayReceipt(receipt(), forge(proper), google.license), 'the normal padding works');
    const shortPadding = `0001${'ff'.repeat(8)}${ending}`;
    assert.equal(readPlayReceipt(receipt(), forge(shortPadding.padEnd(512, '0')), google.license), null);
    assert.equal(readPlayReceipt(receipt(), forge(proper.replace('0001ff', '0002ff')), google.license), null);
  });

  test('a waiting payment is marked as such, and a missing order number falls back to the token', () => {
    const text = receipt({ orderId: undefined, purchaseState: 4 });
    const read = readPlayReceipt(text, sign(text, google.privateKey), google.license);
    assert.equal(read?.isPending, true);
    assert.equal(read?.transactionKey, 'token-1');
  });

  test('a license key is recognised, also with line breaks from copying', () => {
    assert.equal(isPlayLicenseKey(google.license), true);
    const copied = `${google.license.slice(0, 60)}\n ${google.license.slice(60)}\n`;
    assert.ok(readPlayReceipt(receipt(), sign(receipt(), google.privateKey), copied));
    const elliptic = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
    for (const wrong of ['', 'MIIB', google.license.slice(0, 200), elliptic.export({ format: 'der', type: 'spki' }).toString('base64')]) {
      assert.equal(isPlayLicenseKey(wrong), false);
    }
  });
});
