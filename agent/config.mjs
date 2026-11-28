// HSK Agent Trader — configuration and shared definitions
import 'dotenv/config';
import { ethers } from 'ethers';

// Token decimals
export const USDT_DEC = 6;
export const WHSK_DEC = 18;
export const WBTC_DEC = 8;

// HSK configuration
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

// Hard-coded pool addresses for HSK testnet (verified on-chain 28 Nov 2026)
// These are the LIVE pool addresses - do NOT derive via CREATE2
export const POOLS = {
  'WHSK/tUSDT': '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542',
  'WBTC/tUSDT': '0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07',
};

// Calculate pool price from sqrtPriceX96
// price of token1 in terms of token0, adjusted for decimals.
// Uniswap V3: sqrtPriceX96 is Q64.96 fixed-point representation of sqrt(price)
// price = (sqrtPriceX96 / 2^96)^2 = sqrtPriceX96^2 / 2^192
// This gives the price in "raw" terms (base units).
// The price represents: how many base units of token1 per 1 base unit of token0
// To convert to human-readable price (token1 human per token0 human):
// - 1 token0 human = 10^dec0 base units
// - 1 token1 human = 10^dec1 base units
// - rawPrice base units token1 per base unit token0
// - So 1 token0 human = rawPrice * 10^dec0 base units token1
// - = rawPrice * 10^dec0 / 10^dec1 = rawPrice * 10^(dec0 - dec1) tokens token1 human
export function poolPriceFromSqrtPriceX96(sqrtPriceX96, dec0, dec1) {
  const q96 = 2 ** 96;
  const sqrtPriceX96Num = Number(sqrtPriceX96);
  const rawPrice = (sqrtPriceX96Num / q96) ** 2;
  // Adjust for decimals: price in token1 human per token0 human
  const decimalFactor = 10 ** (dec0 - dec1);
  const priceHuman = rawPrice * decimalFactor;
  return priceHuman;
}
