/**
 * Pool TVL measured on-chain, for Uniswap v3 and v4.
 *
 * v3: each pool is its own contract, so `balanceOf(pool)` on both tokens is
 *     the ground truth. We also rebuild the amounts from the pool's ticks, as
 *     a cross-check of the method used for v4.
 * v4: all pools live in one PoolManager, so there is no per-pool balance.
 *     The amounts are rebuilt from the initialized ticks read through the
 *     StateView, at one block, and checked against the pool's own active
 *     liquidity.
 *
 * Every read of one measurement happens at the same block.
 */

import { multicall, blockNumber, encInt, pad32, word, sword, addressAt, decodeSymbol } from "./rpc.js";
import { network as networkByKey } from "./networks.js";
import { MIN_TICK, MAX_TICK, rangesFromTicks, amountsFromRanges } from "./math.js";

const SEL = {
    slot0: "0x3850c7bd", liquidity: "0x1a686502", tickSpacing: "0xd0c93a7c",
    tickBitmap: "0x5339c296", ticks: "0xf30dba93", token0: "0x0dfe1681", token1: "0xd21220a7",
    decimals: "0x313ce567", symbol: "0x95d89b41", balanceOf: "0x70a08231",
    getSlot0: "0xc815641c", getLiquidity: "0xfa6793d5", getTickBitmap: "0x1c7ccb4c",
    getTickLiquidity: "0xcaedab54", poolKeys: "0x86b6be7d",
};
const NATIVE = "0x0000000000000000000000000000000000000000";
const WORDS_PER_CALL = 500;
const TICKS_PER_CALL = 200;

function resolve(opts) {
    const net = opts.network ? networkByKey(opts.network) : null;
    const rpc = opts.rpc ?? net?.rpc;
    if (!rpc) throw new Error("pass `network` or `rpc`");
    return { net, rpc };
}

/**
 * Initialized ticks of a pool at one block.
 * v3: `target` is the pool address. v4: `target` is the StateView and
 * `poolId` the 32-byte pool id; `tickSpacing` is required (it comes from
 * the PoolKey, the StateView does not expose it).
 */
export async function readTicks({ rpc, version, target, poolId = null, tickSpacing = null, block }) {
    const v4 = version === "v4";
    const idHex = v4 ? pad32(poolId) : "";
    const call = (sel, args = "") => ({ target, data: sel + idHex + args });

    const head = await multicall(rpc, v4
        ? [call(SEL.getSlot0), call(SEL.getLiquidity)]
        : [call(SEL.slot0), call(SEL.liquidity), call(SEL.tickSpacing)], block);
    if (!head.every((r) => r.ok && r.data.length >= 64)) throw new Error("slot0 or liquidity did not answer");
    const sqrtPriceX96 = word(head[0].data, 0);
    const tick = Number(sword(head[0].data, 1));
    const liquidity = word(head[1].data, 0);
    if (sqrtPriceX96 === 0n) throw new Error("pool not initialized at this block");
    const spacing = v4 ? Number(tickSpacing) : Number(word(head[2].data, 0));
    if (!(spacing > 0)) throw new Error("invalid tick spacing");

    // Walk the whole bitmap: one bit per tick, compressed by the spacing.
    const compMin = Math.ceil(MIN_TICK / spacing), compMax = Math.floor(MAX_TICK / spacing);
    const words = [];
    for (let w = Math.floor(compMin / 256); w <= Math.floor(compMax / 256); w++) words.push(w);
    const indices = [];
    for (let i = 0; i < words.length; i += WORDS_PER_CALL) {
        const batch = words.slice(i, i + WORDS_PER_CALL);
        const res = await multicall(rpc, batch.map((w) => call(v4 ? SEL.getTickBitmap : SEL.tickBitmap, encInt(w))), block);
        batch.forEach((w, j) => {
            if (!res[j].ok) throw new Error(`tickBitmap(${w}) failed`);
            const bits = word(res[j].data, 0);
            if (bits === 0n) return;
            for (let b = 0; b < 256; b++) if ((bits >> BigInt(b)) & 1n) indices.push((w * 256 + b) * spacing);
        });
    }

    const ticks = [];
    for (let i = 0; i < indices.length; i += TICKS_PER_CALL) {
        const batch = indices.slice(i, i + TICKS_PER_CALL);
        const res = await multicall(rpc, batch.map((t) => call(v4 ? SEL.getTickLiquidity : SEL.ticks, encInt(t))), block);
        batch.forEach((t, j) => {
            if (!res[j].ok || res[j].data.length < 128) throw new Error(`ticks(${t}) failed`);
            const gross = word(res[j].data, 0);
            if (gross === 0n) return;
            ticks.push({ tick: t, liquidityGross: gross, liquidityNet: sword(res[j].data, 1) });
        });
    }
    return { ticks, sqrtPriceX96, tick, liquidity, tickSpacing: spacing };
}

async function tokenInfo(rpc, addresses, block, nativeSymbol) {
    const erc20 = addresses.filter((a) => a !== NATIVE);
    const res = await multicall(rpc, erc20.flatMap((a) => [
        { target: a, data: SEL.decimals }, { target: a, data: SEL.symbol },
    ]), block);
    const info = {};
    erc20.forEach((a, i) => {
        const d = res[i * 2], s = res[i * 2 + 1];
        if (!d.ok) throw new Error(`decimals() failed on ${a}`);
        info[a] = { address: a, decimals: Number(word(d.data, 0)), symbol: s.ok ? decodeSymbol(s.data) : null };
    });
    if (addresses.includes(NATIVE)) info[NATIVE] = { address: NATIVE, decimals: 18, symbol: nativeSymbol ?? "NATIVE" };
    return addresses.map((a) => info[a]);
}

/**
 * Uniswap v3 pool: contract balances (the ground truth) and the amounts
 * rebuilt from ticks, at one block.
 */
export async function tvlV3(opts) {
    const { rpc } = resolve(opts);
    const pool = opts.pool.toLowerCase();
    const block = opts.block ?? await blockNumber(rpc);

    const ids = await multicall(rpc, [{ target: pool, data: SEL.token0 }, { target: pool, data: SEL.token1 }], block);
    if (!ids.every((r) => r.ok)) throw new Error("token0/token1 did not answer: is this a v3 pool?");
    const [a0, a1] = [addressAt(ids[0].data), addressAt(ids[1].data)];
    const [t0, t1] = await tokenInfo(rpc, [a0, a1], block);

    const bal = await multicall(rpc, [
        { target: a0, data: SEL.balanceOf + pad32(pool) },
        { target: a1, data: SEL.balanceOf + pad32(pool) },
    ], block);
    const balances = {
        amount0: Number(word(bal[0].data, 0)) / 10 ** t0.decimals,
        amount1: Number(word(bal[1].data, 0)) / 10 ** t1.decimals,
    };

    const st = await readTicks({ rpc, version: "v3", target: pool, block });
    const { ranges, checks } = rangesFromTicks(st.ticks, st.tick, st.liquidity);
    const fromTicks = amountsFromRanges(ranges, st.sqrtPriceX96, t0.decimals, t1.decimals);

    return {
        version: "v3", pool, block: block.toString(),
        token0: t0, token1: t1,
        balances, fromTicks,
        coverage: {
            token0: balances.amount0 > 0 ? fromTicks.amount0 / balances.amount0 : null,
            token1: balances.amount1 > 0 ? fromTicks.amount1 / balances.amount1 : null,
        },
        state: { tick: st.tick, sqrtPriceX96: st.sqrtPriceX96.toString(), liquidity: st.liquidity.toString(), tickSpacing: st.tickSpacing },
        initializedTicks: st.ticks.length,
        checks,
    };
}

/**
 * Uniswap v4 pool: amounts rebuilt from ticks read through the StateView.
 * The PoolKey (tokens and tick spacing) is read from the network's
 * PositionManager; pass `tickSpacing`, `currency0` and `currency1` for a pool
 * that never had a PositionManager mint.
 */
export async function tvlV4(opts) {
    const { net, rpc } = resolve(opts);
    const stateView = opts.stateView ?? net?.stateView;
    const positionManager = opts.positionManager ?? net?.positionManager;
    if (!stateView) throw new Error("pass `network` or `stateView`");
    const poolId = opts.poolId.toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(poolId)) throw new Error("poolId must be 32 bytes (0x + 64 hex)");
    const block = opts.block ?? await blockNumber(rpc);

    let { tickSpacing = null, currency0 = null, currency1 = null } = opts;
    let fee = null, hooks = null;
    if ((tickSpacing == null || currency0 == null) && positionManager) {
        const arg = poolId.slice(2, 52).padEnd(64, "0"); // bytes25: the first 25 bytes, left-aligned
        const [k] = await multicall(rpc, [{ target: positionManager, data: SEL.poolKeys + arg }], block);
        if (k.ok && k.data.length >= 320) {
            const ts = Number(sword(k.data, 3));
            if (ts > 0) {
                currency0 ??= addressAt(k.data, 0);
                currency1 ??= addressAt(k.data, 1);
                fee = Number(word(k.data, 2));
                tickSpacing ??= ts;
                hooks = addressAt(k.data, 4);
            }
        }
    }
    if (tickSpacing == null || currency0 == null || currency1 == null) {
        throw new Error("pool key not found in the PositionManager: pass tickSpacing, currency0 and currency1");
    }
    const [t0, t1] = await tokenInfo(rpc, [currency0.toLowerCase(), currency1.toLowerCase()], block, net?.native);

    const st = await readTicks({ rpc, version: "v4", target: stateView, poolId, tickSpacing, block });
    const { ranges, checks } = rangesFromTicks(st.ticks, st.tick, st.liquidity);
    const fromTicks = amountsFromRanges(ranges, st.sqrtPriceX96, t0.decimals, t1.decimals);

    return {
        version: "v4", poolId, block: block.toString(),
        token0: t0, token1: t1, fee, hooks,
        fromTicks,
        state: { tick: st.tick, sqrtPriceX96: st.sqrtPriceX96.toString(), liquidity: st.liquidity.toString(), tickSpacing: st.tickSpacing },
        initializedTicks: st.ticks.length,
        checks,
    };
}
