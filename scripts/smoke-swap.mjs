// Smoke swap only: 10 tUSDT -> tWHSK via HSKSwap SwapRouter02.
// Quoter is skipped (its quoteExactInputSingle reverts with no data on this
// deployment); expected output is computed from the pool's live slot0 using
// the project's own verified price function, with 5% slippage buffer.
// Testnet only. Key read from the mode-600 wallet file, never logged.
import { ethers } from 'ethers';
import fs from 'node:fs';
import { poolPriceFromSqrtPriceX96, HSK } from '../agent/config.mjs';

const RPC = 'https://testnet.hsk.xyz';
const WALLET_FILE = '/home/hatch/workspace/user/wallets/hsk-hackathon-wallet.json';
const EVENT_WALLET = '0xA57B99A3b35e991Fc83971fF0C17EC8126f8Bc98';

const TUSDT = '0xD57a8171b83E154145f47DcE512786173a9A36ca';
const TWHSK = '0x198c3EC5530463290e2F16988Bf6B8006F4C6995';
const POOL_WHSK_USDT = '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542';
const ROUTER = '0xa6914E66690c6794244B5f66a09eAEbf66254237';

const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
];
const POOL_ABI = ['function slot0() view returns (uint160,int24,uint16,uint16,uint16,uint8,bool)'];
const ROUTER_ABI = [
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) returns (uint256)',
];

const file = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
const provider = new ethers.JsonRpcProvider(RPC);
const wallet = new ethers.Wallet(file.data[0].private_key, provider);
if (wallet.address.toLowerCase() !== EVENT_WALLET.toLowerCase()) throw new Error('wallet mismatch');

const usdt = new ethers.Contract(TUSDT, ERC20_ABI, wallet);
const whsk = new ethers.Contract(TWHSK, ERC20_ABI, wallet);

const amountIn = 10_000_000n; // 10 tUSDT
const usdtBefore = await usdt.balanceOf(wallet.address);
const whskBefore = await whsk.balanceOf(wallet.address);
console.log('tUSDT before:', ethers.formatUnits(usdtBefore, 6), '| tWHSK before:', ethers.formatUnits(whskBefore, 18));
if (usdtBefore < amountIn) throw new Error('tUSDT balance too low for smoke swap');

// Live pool price from slot0 (token0 = tWHSK 18 dec, token1 = tUSDT 6 dec)
const pool = new ethers.Contract(POOL_WHSK_USDT, POOL_ABI, provider);
const [sqrtPriceX96] = await pool.slot0();
const priceUsdtPerWhsk = poolPriceFromSqrtPriceX96(sqrtPriceX96, 18, 6);
console.log('Live pool price:', priceUsdtPerWhsk, 'USDT per WHSK');
const expectedOut = 10 / priceUsdtPerWhsk; // tWHSK for 10 tUSDT
const expectedOutWei = ethers.parseUnits(expectedOut.toFixed(6), 18);
const amountOutMin = (expectedOutWei * 95n) / 100n;
console.log(`Expected out ~${expectedOut.toFixed(4)} tWHSK, min out (95%): ${ethers.formatUnits(amountOutMin, 18)}`);

const allowance = await usdt.allowance(wallet.address, ROUTER);
if (allowance < amountIn) {
  const atx = await usdt.approve(ROUTER, amountIn);
  console.log('approve sent', atx.hash);
  await atx.wait(1);
}

const router = new ethers.Contract(ROUTER, ROUTER_ABI, wallet);
const params = {
  tokenIn: TUSDT,
  tokenOut: TWHSK,
  fee: 3000,
  recipient: wallet.address,
  deadline: Math.floor(Date.now() / 1000) + 600,
  amountIn,
  amountOutMinimum: amountOutMin,
  sqrtPriceLimitX96: 0,
};
const simOut = await router.exactInputSingle.staticCall(params);
console.log('Swap simulation OK, sim out:', ethers.formatUnits(simOut, 18), 'tWHSK');

const stx = await router.exactInputSingle(params);
console.log('swap sent', stx.hash);
const rc = await stx.wait(1);
const usdtAfter = await usdt.balanceOf(wallet.address);
const whskAfter = await whsk.balanceOf(wallet.address);
console.log(`swap confirmed block ${rc.blockNumber}`);
console.log('tUSDT:', ethers.formatUnits(usdtBefore, 6), '->', ethers.formatUnits(usdtAfter, 6));
console.log('tWHSK:', ethers.formatUnits(whskBefore, 18), '->', ethers.formatUnits(whskAfter, 18));
console.log('=== SUMMARY ===');
console.log(JSON.stringify({ swap: 'ok', tx: stx.hash, block: rc.blockNumber, amountIn: amountIn.toString(), amountOutMin: amountOutMin.toString(), tUsdtAfter: usdtAfter.toString(), tWhskAfter: whskAfter.toString() }, null, 2));
