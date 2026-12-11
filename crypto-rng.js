/**
 * CryptoRNG — Cryptographically Secure Random Number Generator (CSPRNG)
 * Uses exclusively window.crypto.getRandomValues() with rejection sampling
 * to guarantee exact uniform 1/N probability with zero modulo bias.
 */
(function (global) {
  'use strict';

  const UINT32_RANGE = 0x100000000; // 2^32
  const BUFFER_SIZE = 256;
  const visualBuffer = new Uint32Array(BUFFER_SIZE);
  let visualCursor = BUFFER_SIZE;

  function ensureCrypto() {
    if (!global.crypto || typeof global.crypto.getRandomValues !== 'function') {
      throw new Error(
        'Este navegador no soporta window.crypto.getRandomValues() (Web Crypto API).'
      );
    }
  }

  /**
   * Returns a single cryptographically secure 32-bit unsigned integer.
   */
  function getRandomUint32() {
    ensureCrypto();
    const arr = new Uint32Array(1);
    global.crypto.getRandomValues(arr);
    return arr[0];
  }

  /**
   * Fast buffered CSPRNG float in [0, 1) for visual/physics effects.
   * Still 100% backed by window.crypto.getRandomValues() — never Math.random().
   */
  function getVisualFloat() {
    ensureCrypto();
    if (visualCursor >= BUFFER_SIZE) {
      global.crypto.getRandomValues(visualBuffer);
      visualCursor = 0;
    }
    return visualBuffer[visualCursor++] / UINT32_RANGE;
  }

  /**
   * Uniform random float in [min, max) using CSPRNG.
   */
  function getVisualRange(min, max) {
    return min + getVisualFloat() * (max - min);
  }

  /**
   * Unbiased uniform random integer in [0, max - 1] using rejection sampling.
   * Eliminates modulo bias completely: every outcome has exact probability 1 / max.
   *
   * @param {number} max - Positive integer <= 2^32
   * @returns {number} Integer in [0, max - 1]
   */
  function getUniformInt(max) {
    ensureCrypto();
    if (!Number.isInteger(max) || max < 1 || max > UINT32_RANGE) {
      throw new RangeError('max debe ser un entero positivo entre 1 y 2^32.');
    }
    if (max === 1) {
      return 0;
    }

    // Largest multiple of `max` that fits within [0, 2^32]
    const limit = UINT32_RANGE - (UINT32_RANGE % max);
    const buf = new Uint32Array(1);
    let sample;

    // Rejection sampling: discard values >= limit so modulo distribution is perfectly flat
    do {
      global.crypto.getRandomValues(buf);
      sample = buf[0];
    } while (sample >= limit);

    return sample % max;
  }

  /**
   * Generates a short 8-character cryptographic hex draw audit ID.
   */
  function generateDrawId() {
    ensureCrypto();
    const bytes = new Uint8Array(4);
    global.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  /**
   * Picks a single impartial winner from an array of participants.
   *
   * @param {Array} participants
   * @returns {{ index: number, winner: any, total: number, probabilityPercent: string, drawId: string }}
   */
  function pickWinner(participants) {
    if (!Array.isArray(participants) || participants.length < 2) {
      throw new Error('Se necesitan al menos 2 participantes para realizar el sorteo.');
    }

    const total = participants.length;
    const index = getUniformInt(total);
    const probability = (100 / total);
    const probabilityPercent =
      probability >= 10
        ? probability.toFixed(1)
        : probability >= 1
          ? probability.toFixed(2)
          : probability.toFixed(3);

    return {
      index,
      winner: participants[index],
      total,
      probabilityPercent,
      drawId: generateDrawId(),
    };
  }

  global.CryptoRNG = {
    getRandomUint32,
    getUniformInt,
    getVisualFloat,
    getVisualRange,
    generateDrawId,
    pickWinner,
  };
})(window);
