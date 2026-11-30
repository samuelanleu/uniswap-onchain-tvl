/**
 * Minimal JSON-RPC and Multicall3 helpers. No dependencies: only `fetch`
 * (Node.js 18+).
 */

/** Multicall3 has the same address on every supported network. */
export const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11";
const AGGREGATE3 = "0x82ad56cb"; // aggregate3((address,bool,bytes)[])

const hex64 = (x) => BigInt(x).toString(16).padStart(64, "0");

/** Signed integer as a 32-byte ABI word (two's complement). */
export const encInt = (v) => hex64(BigInt(v) < 0n ? (1n << 256n) + BigInt(v) : BigInt(v));

/** Address or hash as a 32-byte ABI word, lower case, no 0x. */
export const pad32 = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");

/** Word `i` of ABI return data (hex without 0x), unsigned. */
export const word = (data, i = 0) => BigInt("0x" + (data.slice(i * 64, i * 64 + 64) || "0"));

/** Word `i`, sign-extended from 256 bits (int24 and int128 arrive this way). */
export const sword = (data, i = 0) => {
    const v = word(data, i);
    return v >= 1n << 255n ? v - (1n << 256n) : v;
};

/** Address held in word `i`. */
export const addressAt = (data, i = 0) => "0x" + data.slice(i * 64 + 24, i * 64 + 64);

const blockTag = (block) => (block == null || block === "latest" ? "latest" : "0x" + BigInt(block).toString(16));

let nextId = 1;

/** One JSON-RPC request. Throws on transport or node errors. */
export async function jsonRpc(url, method, params) {
    const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { throw new Error(`${method}: non-JSON response (HTTP ${res.status})`); }
    if (body.error) throw new Error(`${method}: ${body.error.message ?? JSON.stringify(body.error)}`);
    return body.result;
}

export async function blockNumber(url) {
    return BigInt(await jsonRpc(url, "eth_blockNumber", []));
}

export async function ethCall(url, to, data, block) {
    return jsonRpc(url, "eth_call", [{ to, data }, blockTag(block)]);
}

/** Encode `aggregate3` with `allowFailure = true` for every call. */
export function encodeAggregate3(calls) {
    const bodies = calls.map(({ target, data }) => {
        const raw = data.replace(/^0x/, "");
        const len = raw.length / 2;
        const padded = raw.padEnd(Math.ceil(len / 32) * 64, "0");
        return pad32(target) + hex64(1) + hex64(0x60) + hex64(len) + padded;
    });
    let head = hex64(0x20) + hex64(calls.length);
    let offset = 32 * calls.length;
    for (const b of bodies) { head += hex64(offset); offset += b.length / 2; }
    return AGGREGATE3 + head + bodies.join("");
}

/** Decode `(bool success, bytes returnData)[]` into `[{ ok, data }]`, data as hex without 0x. */
export function decodeAggregate3(hexStr) {
    const d = hexStr.replace(/^0x/, "");
    const w = (i) => BigInt("0x" + d.slice(i * 64, i * 64 + 64));
    const base = Number(w(0)) / 32;
    const n = Number(w(base));
    const out = [];
    for (let i = 0; i < n; i++) {
        const t = base + 1 + Number(w(base + 1 + i)) / 32;
        const ok = w(t) === 1n;
        const bo = t + Number(w(t + 1)) / 32;
        const len = Number(w(bo));
        out.push({ ok, data: d.slice((bo + 1) * 64, (bo + 1) * 64 + len * 2) });
    }
    return out;
}

/**
 * Several reads in ONE eth_call at the same block. `calls` = `[{ target, data }]`.
 * Returns `[{ ok, data }]` in the same order.
 */
export async function multicall(url, calls, block) {
    if (calls.length === 0) return [];
    const result = await ethCall(url, MULTICALL3, encodeAggregate3(calls), block);
    if (!result || result === "0x") throw new Error(`multicall returned no data at block ${block}`);
    const out = decodeAggregate3(result);
    if (out.length !== calls.length) throw new Error(`multicall returned ${out.length} results for ${calls.length} calls`);
    return out;
}

/** Decode an ERC-20 `symbol()` return: ABI string, or bytes32 on older tokens. */
export function decodeSymbol(data) {
    if (!data) return null;
    if (data.length >= 192 && word(data, 0) === 32n) {
        const len = Number(word(data, 1));
        const bytes = data.slice(128, 128 + len * 2);
        return Buffer.from(bytes, "hex").toString("utf8");
    }
    return Buffer.from(data.slice(0, 64), "hex").toString("utf8").replace(/\0+$/, "") || null;
}
