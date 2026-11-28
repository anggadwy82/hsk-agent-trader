// HSK Agent Trader — monitor + trade loop (scaffold; core logic is Kiro's build task).
// Reads WHSK/tUSDT + WBTC/tUSDT pool prices from HSKSwap (Uniswap V3 slot0),
// compares against the Supra oracle, and (when DRY_RUN=false) executes
// swaps through the AgentVault with on-chain risk caps.
//
// HSK testnet (chain 133) — addresses verified on-chain 28 Nov 2026.
// See README.md and ../hsk-testnet-recon.md for sources.
import 'dotenv/config';
import { ethers } from 'ethers';

export const HSK = {
  chainId: 133,
  rpc: process.env.HSK_RPC_URL || 'https://testnet.hsk.xyz',
  router: '0xa6914E66690c6794244B5f66a09eAEbf66254237',
  quoter: '0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC',
  pools: {
    'WHSK/tUSDT': '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542',
    'WBTC/tUSDT': '0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07',
  },
  tokens: {
    tUSDT: '0xD57a8171b83E154145f47DcE512786173a9A36ca',
    tWBTC: '0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2',
    tWHSK: '0x198c3EC5530463290e2F16988Bf6B8006F4C6995',
  },
  supraPullOracle: '0x443A0f4Da5d2fdC47de3eeD45Af41d399F0E5702',
};

// Minimal Uniswap V3 pool ABI for price reads.
export const POOL_ABI = [
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
];

export function poolPriceFromSqrtPriceX96(sqrtPriceX96, dec0, dec1) {
  // price of token1 in terms of token0, adjusted for decimals.
  const q96 = 2n ** 96n;
  const ratio = (BigInt(sqrtPriceX96) * BigInt(sqrtPriceX96)) / (q96 * q96);
  // NOTE: placeholder math — Kiro to implement exact decimal-safe conversion.
  return Number(ratio) * 10 ** (dec0 - dec1);
}

async function main() {
  const provider = new ethers.JsonRpcProvider(HSK.rpc);
  const chainId = Number((await provider.getNetwork()).chainId);
  console.log(`HSK Agent Trader — chain ${chainId} (expect 133), DRY_RUN=${process.env.DRY_RUN ?? 'true'}`);
  // TODO (Kiro): poll pools, fetch Supra oracle price, compute spread,
  // apply strategy (MIN_SPREAD_BPS), execute via AgentVault, journal trades.
  for (const [name, addr] of Object.entries(HSK.pools)) {
    const pool = new ethers.Contract(addr, POOL_ABI, provider);
    const [sqrtPriceX96, tick] = await pool.slot0();
    const liq = await pool.liquidity();
    console.log(`${name}: tick=${tick} sqrtPriceX96=${sqrtPriceX96} liquidity=${liq}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
