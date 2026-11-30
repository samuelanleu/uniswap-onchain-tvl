/**
 * Concentrated-liquidity math (Uniswap v3 and v4 share it).
 *
 *   raw price P = raw token1 / raw token0 = 1.0001^tick
 *   sqrtPriceX96 = sqrt(P) * 2^96
 *
 * Amounts are computed in floating point and returned in token units
 * (divided by 10^decimals). That is precise enough for TVL; it is not meant
 * for settling balances.
 */

const Q96 = 2 ** 96;

export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

export const sqrtPriceFromTick = (tick) => Math.pow(1.0001, Number(tick) / 2);

/**
 * Token amounts backing `liquidity` between two ticks at the current price.
 */
export function amountsForLiquidity({ liquidity, tickLower, tickUpper, sqrtPriceX96, decimals0, decimals1 }) {
    const L = Number(liquidity);
    if (!(L > 0) || !(tickUpper > tickLower)) return { amount0: 0, amount1: 0 };
    const sl = sqrtPriceFromTick(tickLower);
    const su = sqrtPriceFromTick(tickUpper);
    const sp = Number(sqrtPriceX96) / Q96;
    let raw0 = 0, raw1 = 0;
    if (sp <= sl) raw0 = L * (1 / sl - 1 / su);          // below the range: all token0
    else if (sp < su) {                                    // in range: both tokens
        raw0 = L * (1 / sp - 1 / su);
        raw1 = L * (sp - sl);
    } else raw1 = L * (su - sl);                           // above the range: all token1
    return { amount0: raw0 / 10 ** Number(decimals0), amount1: raw1 / 10 ** Number(decimals1) };
}

/**
 * Turn initialized ticks into ranges with their active liquidity and run the
 * three integrity checks.
 *
 * `liquidityNet` is the change in active liquidity when the price crosses the
 * tick upwards, so the running sum between tick i and tick i+1 is the
 * liquidity of that range. The checks:
 *
 *  - `sumIsZero`: every position adds at its lower tick and removes at its
 *    upper tick, so the net over all ticks must be zero. Necessary, not
 *    sufficient: the ends can pair up in total while the path is wrong.
 *  - `neverNegative`: the running sum can never go below zero.
 *  - `matchesPoolLiquidity`: the running sum at the current tick must equal
 *    the active liquidity the pool reports on its own. This is the check that
 *    catches missing ticks.
 */
export function rangesFromTicks(ticks, currentTick, poolLiquidity) {
    const sorted = [...ticks].sort((a, b) => a.tick - b.tick);
    const ranges = [];
    let running = 0n, minimum = 0n, atCurrent = 0n, sum = 0n;
    for (let i = 0; i < sorted.length; i++) {
        running += sorted[i].liquidityNet;
        sum += sorted[i].liquidityNet;
        if (running < minimum) minimum = running;
        if (sorted[i].tick <= currentTick) atCurrent = running;
        const next = sorted[i + 1];
        if (next && running > 0n) ranges.push({ tickLower: sorted[i].tick, tickUpper: next.tick, liquidity: running });
    }
    const checks = {
        sumIsZero: sum === 0n,
        neverNegative: minimum >= 0n,
        matchesPoolLiquidity: poolLiquidity == null ? null : atCurrent === BigInt(poolLiquidity),
    };
    checks.ok = checks.sumIsZero && checks.neverNegative && checks.matchesPoolLiquidity !== false;
    return { ranges, checks };
}

/** Sum the token amounts of every range at the current price. */
export function amountsFromRanges(ranges, sqrtPriceX96, decimals0, decimals1) {
    let amount0 = 0, amount1 = 0;
    for (const r of ranges) {
        const a = amountsForLiquidity({ ...r, sqrtPriceX96, decimals0, decimals1 });
        amount0 += a.amount0;
        amount1 += a.amount1;
    }
    return { amount0, amount1 };
}
