# uniswap-onchain-tvl

Measure the TVL of Uniswap v3 and v4 pools from the chain instead of the subgraph. No dependencies, no API keys: Node.js 18+ and a JSON-RPC endpoint.

Built and used by [Bamboo Capital](https://bamboo-capital.pages.dev), a liquidity analytics site for Uniswap v3 and v4.

## Why

Most LP tools read pool TVL from the public Uniswap subgraphs. That figure comes from a running total of deposits that does not subtract every withdrawal and fee collection, so it drifts upward over time. In August 2026 we compared it with what each pool contract actually holds (`balanceOf` on both tokens) on 142 pools across 8 networks:

| Network | Subgraph TVL ÷ contract balance (median) |
| --- | --- |
| Polygon | 10.2× |
| Ethereum | 6.9× |
| Arbitrum | 6.1× |
| Avalanche | 4.3× |
| BNB Chain | 3.6× |
| Base | 2.5× |
| Optimism | 1.0× |
| Unichain | 1.0× |

Optimism and Unichain were measured on non-official subgraph deployments. One example: on USDC/WETH 0.05% on Ethereum the subgraph reported $408M while the contract held about $98M. DefiLlama and Uniswap Labs' own data API agreed with the contract.

An inflated TVL understates fee returns, so LPs misjudge which pools pay.

## How it works

**v3.** Each pool is its own contract, so `balanceOf(pool)` on both tokens is the ground truth. The library also rebuilds the amounts from the pool's ticks, as a cross-check of the v4 method.

**v4.** All pools live in one PoolManager, so there is no per-pool balance. The library:

1. reads the pool's tick bitmap and every initialized tick through the network's StateView,
2. turns them into price ranges with their active liquidity (the running sum of `liquidityNet`),
3. converts each range into token amounts at the current price.

All reads of one measurement go through Multicall3 at the same block, so the ladder of ticks is consistent with itself.

### The three checks

A result is only reliable when all three pass:

- **Sum is zero.** Every position adds liquidity at its lower tick and removes it at its upper tick, so `liquidityNet` must sum to zero. Necessary, not sufficient.
- **Never negative.** The running sum can never go below zero; a negative range does not exist.
- **Matches the pool.** The running sum at the current tick must equal the active liquidity the pool reports on its own. This is the check that catches missing ticks.

### What the rebuild does not include

Ticks only describe active liquidity. A pool contract also holds fees and withdrawn liquidity that LPs have not collected yet. So the rebuild is a lower bound of the contract balance, and the gap can be large in old, high-volume pools. Example, USDC/WETH 0.05% on Ethereum at block 26,530,666: the rebuild covered 50% of the USDC side and 92% of the WETH side, with unclaimed protocol fees at only 144 USDC. A multiple above the balance, as the subgraph shows, is an error; a gap below it is expected.

## Usage

```bash
git clone https://github.com/samuelanleu/uniswap-onchain-tvl
cd uniswap-onchain-tvl
node bin/cli.js v3 --network ethereum --pool 0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640
node bin/cli.js v4 --network ethereum --pool 0xdce6394339af00981949f5f3baf27e3610c76326a700af57e4b3e3ae4977f78d
```

```text
v3 USDC/WETH at block 26530666
  contract balances : 11,477,939.0404 USDC · 33,548.5627 WETH
  rebuilt from ticks: 5,782,121.1811 USDC · 30,911.8913 WETH
  ticks / balance   : 50.4% · 92.1%
  initialized ticks : 1560
  checks            : sum of liquidityNet is zero yes · running sum never negative yes · matches pool liquidity yes
  verdict           : reliable
```

Options: `--rpc <url>` to use your own node, `--block <number>` to measure a past block (needs an archive node), `--json` for machine-readable output, `--tick-spacing <n>` for a v4 pool that never had a PositionManager mint.

As a library:

```js
import { tvlV3, tvlV4 } from "./src/index.js";

const v3 = await tvlV3({ network: "arbitrum", pool: "0x..." });
const v4 = await tvlV4({ network: "base", poolId: "0x..." });
console.log(v4.fromTicks, v4.checks);
```

Results are in token units. Pricing in USD is left to the caller.

## Networks

Ethereum, Arbitrum, Optimism, Base, Polygon, BNB Chain, Avalanche and Unichain, with public PublicNode endpoints by default. The StateView and PositionManager addresses are in [`src/networks.js`](src/networks.js). Public endpoints rate-limit; for regular use pass your own `--rpc`.

## Tests

```bash
npm test
```

Offline tests cover the ABI encoding, the range construction, the three checks and the amount math.

## License

MIT
