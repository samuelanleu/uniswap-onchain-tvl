#!/usr/bin/env node
/**
 *   uniswap-onchain-tvl v3 --network ethereum --pool 0x88e6...5640
 *   uniswap-onchain-tvl v4 --network ethereum --pool 0xdce6...f78d
 *
 * Options: --rpc <url>  --block <number>  --json
 */
import { tvlV3, tvlV4 } from "../src/index.js";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const version = argv[0];
if (!["v3", "v4"].includes(version) || !opt("pool")) {
    console.error("usage: uniswap-onchain-tvl <v3|v4> --network <name> --pool <address|poolId> [--rpc url] [--block n] [--json]");
    process.exit(2);
}
const args = { network: opt("network"), rpc: opt("rpc"), block: opt("block") ? BigInt(opt("block")) : undefined };
const tickSpacing = opt("tick-spacing");

const r = version === "v3"
    ? await tvlV3({ ...args, pool: opt("pool") })
    : await tvlV4({ ...args, poolId: opt("pool"), tickSpacing: tickSpacing ? Number(tickSpacing) : undefined });

if (argv.includes("--json")) {
    console.log(JSON.stringify(r, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    process.exit(0);
}

const f = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 4 });
const pct = (x) => (x == null ? "n/a" : (x * 100).toFixed(1) + "%");
const s0 = r.token0.symbol ?? "token0", s1 = r.token1.symbol ?? "token1";
console.log(`${r.version} ${s0}/${s1} at block ${r.block}`);
if (r.balances) {
    console.log(`  contract balances : ${f(r.balances.amount0)} ${s0} · ${f(r.balances.amount1)} ${s1}`);
}
console.log(`  rebuilt from ticks: ${f(r.fromTicks.amount0)} ${s0} · ${f(r.fromTicks.amount1)} ${s1}`);
if (r.coverage) console.log(`  ticks / balance   : ${pct(r.coverage.token0)} · ${pct(r.coverage.token1)}`);
console.log(`  initialized ticks : ${r.initializedTicks}`);
const c = r.checks;
console.log(`  checks            : sum of liquidityNet is zero ${c.sumIsZero ? "yes" : "NO"}` +
    ` · running sum never negative ${c.neverNegative ? "yes" : "NO"}` +
    ` · matches pool liquidity ${c.matchesPoolLiquidity ? "yes" : "NO"}`);
console.log(`  verdict           : ${c.ok ? "reliable" : "do not publish"}`);
