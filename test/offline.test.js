// Offline tests: no network. Run with `npm test`.
import assert from "node:assert/strict";
import { encodeAggregate3, decodeAggregate3, encInt, sword, decodeSymbol } from "../src/rpc.js";
import { rangesFromTicks, amountsForLiquidity, sqrtPriceFromTick } from "../src/math.js";

// Signed ints round-trip through ABI words.
assert.equal(sword(encInt(-887220)), -887220n);
assert.equal(sword(encInt(60)), 60n);

// aggregate3 encoding starts with its selector and two calls decode back.
const enc = encodeAggregate3([{ target: "0x" + "11".repeat(20), data: "0x3850c7bd" }, { target: "0x" + "22".repeat(20), data: "0x1a686502" }]);
assert.ok(enc.startsWith("0x82ad56cb"));
const ret = "0x" + [
    "20", "2", "40", "c0", // array head: offset, length, two element offsets
    "1", "40", "20", "7b", // (true, bytes(32) = 123)
    "0", "40", "0",        // (false, empty bytes)
].map((h) => h.padStart(64, "0")).join("");
const dec = decodeAggregate3(ret);
assert.equal(dec.length, 2);
assert.equal(dec[0].ok, true);
assert.equal(BigInt("0x" + dec[0].data), 123n);
assert.equal(dec[1].ok, false);

// symbol(): ABI string and bytes32.
const str = "20".padStart(64, "0") + "3".padStart(64, "0") + Buffer.from("ETH").toString("hex").padEnd(64, "0");
assert.equal(decodeSymbol(str), "ETH");
assert.equal(decodeSymbol(Buffer.from("MKR").toString("hex").padEnd(64, "0")), "MKR");

// Two positions: [-120, 120) with L=1000 and [0, 240) with L=500, price at tick 60.
const ticks = [
    { tick: -120, liquidityNet: 1000n }, { tick: 0, liquidityNet: 500n },
    { tick: 120, liquidityNet: -1000n }, { tick: 240, liquidityNet: -500n },
];
const ok = rangesFromTicks(ticks, 60, 1500n);
assert.deepEqual(ok.checks, { sumIsZero: true, neverNegative: true, matchesPoolLiquidity: true, ok: true });
assert.equal(ok.ranges.length, 3);

// A missing tick breaks the checks.
const broken = rangesFromTicks(ticks.slice(1), 60, 1500n);
assert.equal(broken.checks.ok, false);

// Amounts: below the range only token0, above only token1.
const sp = (t) => BigInt(Math.round(sqrtPriceFromTick(t) * 2 ** 96));
const below = amountsForLiquidity({ liquidity: 1e18, tickLower: 100, tickUpper: 200, sqrtPriceX96: sp(0), decimals0: 18, decimals1: 18 });
assert.ok(below.amount0 > 0 && below.amount1 === 0);
const above = amountsForLiquidity({ liquidity: 1e18, tickLower: -200, tickUpper: -100, sqrtPriceX96: sp(0), decimals0: 18, decimals1: 18 });
assert.ok(above.amount1 > 0 && above.amount0 === 0);

console.log("all offline tests passed");
