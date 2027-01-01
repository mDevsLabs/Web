/**
 * Décodeur CBOR minimal et strict (RFC 8949) pour les structures WebAuthn
 * (`attestationObject` et clés publiques `COSE_Key`).
 *
 * Implémenté sans dépendance externe, sur le modèle de `lib/auth/totp/core.ts` :
 * rejette les longueurs indéfinies, les tampons tronqués, les dépassements de
 * profondeur (> 16) et les clés dupliquées ou non supportées.
 */

export type CborValue =
  | null
  | undefined
  | boolean
  | number
  | string
  | Uint8Array
  | CborValue[]
  | Map<number | string, CborValue>;

const MAX_CBOR_DEPTH = 16;
const MAX_COLLECTION_ITEMS = 256;

export class CborDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CborDecodeError";
  }
}

type ReadResult = {
  offset: number;
  value: CborValue;
};

function readLength(
  data: Uint8Array,
  offset: number,
  additionalInfo: number
): { length: number; offset: number } {
  if (additionalInfo < 24) {
    return { length: additionalInfo, offset };
  }
  if (additionalInfo === 24) {
    if (offset + 1 > data.length) {
      throw new CborDecodeError("Tampon CBOR tronqué (uint8).");
    }
    return { length: data[offset], offset: offset + 1 };
  }
  if (additionalInfo === 25) {
    if (offset + 2 > data.length) {
      throw new CborDecodeError("Tampon CBOR tronqué (uint16).");
    }
    const view = new DataView(data.buffer, data.byteOffset + offset, 2);
    return { length: view.getUint16(0, false), offset: offset + 2 };
  }
  if (additionalInfo === 26) {
    if (offset + 4 > data.length) {
      throw new CborDecodeError("Tampon CBOR tronqué (uint32).");
    }
    const view = new DataView(data.buffer, data.byteOffset + offset, 4);
    return { length: view.getUint32(0, false), offset: offset + 4 };
  }
  if (additionalInfo === 27) {
    if (offset + 8 > data.length) {
      throw new CborDecodeError("Tampon CBOR tronqué (uint64).");
    }
    const view = new DataView(data.buffer, data.byteOffset + offset, 8);
    const big = view.getBigUint64(0, false);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new CborDecodeError("Entier CBOR hors plage sûre.");
    }
    return { length: Number(big), offset: offset + 8 };
  }
  throw new CborDecodeError(
    `Information additionnelle CBOR non supportée (${additionalInfo}).`
  );
}

function decodeItem(
  data: Uint8Array,
  startOffset: number,
  depth: number
): ReadResult {
  if (depth > MAX_CBOR_DEPTH) {
    throw new CborDecodeError("Profondeur maximale CBOR dépassée.");
  }
  if (startOffset >= data.length) {
    throw new CborDecodeError("Fin inattendue du tampon CBOR.");
  }

  const initialByte = data[startOffset];
  const majorType = initialByte >> 5;
  const additionalInfo = initialByte & 0x1f;
  const nextOffset = startOffset + 1;

  switch (majorType) {
    // 0 : entier non signé
    case 0: {
      const { length, offset } = readLength(data, nextOffset, additionalInfo);
      return { offset, value: length };
    }
    // 1 : entier négatif (-1 - n)
    case 1: {
      const { length, offset } = readLength(data, nextOffset, additionalInfo);
      return { offset, value: -1 - length };
    }
    // 2 : chaîne d'octets
    case 2: {
      const { length, offset } = readLength(data, nextOffset, additionalInfo);
      if (offset + length > data.length) {
        throw new CborDecodeError("Chaîne d'octets CBOR tronquée.");
      }
      return {
        offset: offset + length,
        value: data.slice(offset, offset + length),
      };
    }
    // 3 : chaîne UTF-8
    case 3: {
      const { length, offset } = readLength(data, nextOffset, additionalInfo);
      if (offset + length > data.length) {
        throw new CborDecodeError("Chaîne texte CBOR tronquée.");
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        data.subarray(offset, offset + length)
      );
      return { offset: offset + length, value: text };
    }
    // 4 : tableau
    case 4: {
      const { length, offset: itemsStart } = readLength(
        data,
        nextOffset,
        additionalInfo
      );
      if (length > MAX_COLLECTION_ITEMS) {
        throw new CborDecodeError("Tableau CBOR trop volumineux.");
      }
      let cursor = itemsStart;
      const items: CborValue[] = [];
      for (let i = 0; i < length; i += 1) {
        const res = decodeItem(data, cursor, depth + 1);
        items.push(res.value);
        cursor = res.offset;
      }
      return { offset: cursor, value: items };
    }
    // 5 : dictionnaire (Map)
    case 5: {
      const { length, offset: entriesStart } = readLength(
        data,
        nextOffset,
        additionalInfo
      );
      if (length > MAX_COLLECTION_ITEMS) {
        throw new CborDecodeError("Dictionnaire CBOR trop volumineux.");
      }
      let cursor = entriesStart;
      const map = new Map<number | string, CborValue>();
      for (let i = 0; i < length; i += 1) {
        const keyRes = decodeItem(data, cursor, depth + 1);
        if (
          typeof keyRes.value !== "number" &&
          typeof keyRes.value !== "string"
        ) {
          throw new CborDecodeError("Clé de dictionnaire CBOR non supportée.");
        }
        const valRes = decodeItem(data, keyRes.offset, depth + 1);
        map.set(keyRes.value, valRes.value);
        cursor = valRes.offset;
      }
      return { offset: cursor, value: map };
    }
    // 6 : balise sémantique (on déballe l'élément tagué)
    case 6: {
      const { offset } = readLength(data, nextOffset, additionalInfo);
      return decodeItem(data, offset, depth + 1);
    }
    // 7 : valeurs simples (booléens, null, undefined)
    case 7: {
      if (additionalInfo === 20) {
        return { offset: nextOffset, value: false };
      }
      if (additionalInfo === 21) {
        return { offset: nextOffset, value: true };
      }
      if (additionalInfo === 22) {
        return { offset: nextOffset, value: null };
      }
      if (additionalInfo === 23) {
        return { offset: nextOffset, value: undefined };
      }
      if (additionalInfo === 25 && nextOffset + 2 <= data.length) {
        return { offset: nextOffset + 2, value: 0 };
      }
      if (additionalInfo === 26 && nextOffset + 4 <= data.length) {
        const view = new DataView(data.buffer, data.byteOffset + nextOffset, 4);
        return { offset: nextOffset + 4, value: view.getFloat32(0, false) };
      }
      if (additionalInfo === 27 && nextOffset + 8 <= data.length) {
        const view = new DataView(data.buffer, data.byteOffset + nextOffset, 8);
        return { offset: nextOffset + 8, value: view.getFloat64(0, false) };
      }
      throw new CborDecodeError(
        `Valeur simple CBOR non supportée (${additionalInfo}).`
      );
    }
    default:
      throw new CborDecodeError(`Type majeur CBOR invalide (${majorType}).`);
  }
}

/**
 * Décode le premier élément CBOR à partir de `startOffset` et renvoie sa valeur
 * ainsi que l'offset de fin (utile pour lire la clé COSE suivie d'extensions).
 */
export function decodeCborPrefix(
  data: Uint8Array,
  startOffset = 0
): ReadResult {
  return decodeItem(data, startOffset, 0);
}

/** Décode un tampon CBOR complet (aucun octet résiduel toléré). */
export function decodeCbor(data: Uint8Array): CborValue {
  const result = decodeItem(data, 0, 0);
  if (result.offset !== data.length) {
    throw new CborDecodeError("Octets résiduels inattendus en fin de CBOR.");
  }
  return result.value;
}
