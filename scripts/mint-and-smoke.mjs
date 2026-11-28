// Mint + smoke test for HSK Agent Trader (HSK testnet, chain 133).
// Testnet only. Reads the event wallet key from the mode-600 wallet file.
// NEVER logs the private key. Simulates (staticCall) before every tx.
import { ethers } from 'ethers';
import fs from 'node:fs';

const RPC = 'https://testnet.hsk.xyz';
const WALLET_FILE = '/home/hatch/workspace/user/wallets/hsk-hackathon-wallet.json';
const EVENT_WALLET = '0xA57B99A3b35e991Fc83971fF0C17EC8126f8Bc98';

const TOKENS = {
  tUSDT: { addr: '0xD57a8171b83E154145f47DcE512786173a9A36ca', dec: 6, faucetAmount: '1000' },
  tWBTC: { addr: '0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2', dec: 8, faucetAmount: '0.01' },
  tWHSK: { addr: '0x198c3EC5530463290e2F16988Bf6B8006F4C6995', dec: 18, faucetAmount: '10000' },
};
const ROUTER = '0xa6914E66690c6794244B5f66a09eAEbf66254237';
const QUOTER = '0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC';

const ERC20_ABI = [
  'function faucet()',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)',
  'function symbol() view returns (string)',
];
const QUOTER_ABI = [
  'function quoteExactInputSingle(address,address,uint24,uint256,uint160) view returns (uint256,uint160,uint32,uint256)',
];
const ROUTER_ABI = [
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 deadline, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) returns (uint256)',
];

const summary = { wallet: EVENT_WALLET, chain: 133, mints: {}, swap: null };

const file = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
const pk = file.data[0].private_key;

const provider = new ethers.JsonRpcProvider(RPC);
const wallet = new ethers.Wallet(pk, provider);
if (wallet.address.toLowerCase() !== EVENT_WALLET.toLowerCase()) {
  throw new Error('Wallet key does not match the event wallet address');
}
console.log('Wallet OK:', wallet.address);
console.log('HSK balance:', ethers.formatEther(await provider.getBalance(wallet.address)));

// --- 1. Mint test tokens via faucet() ---
for (const [sym, t] of Object.entries(TOKENS)) {
  const c = new ethers.Contract(t.addr, ERC20_ABI, wallet);
  const before = await c.balanceOf(wallet.address);
  try {
    await c.faucet.staticCall();
  } catch (e) {
    console.log(`${sym}: faucet() simulation REVERTED, skipping. reason: ${e?.reason ?? e?.message ?? e}`);
    summary.mints[sym] = { status: 'sim-revert', before: before.toString() };
    continue;
  }
  const tx = await c.faucet();
  console.log(`${sym}: faucet() sent ${tx.hash}`);
  const rc = await tx.wait(1);
  const after = await c.balanceOf(wallet.address);
  console.log(`${sym}: confirmed block ${rc.blockNumber}, balance ${ethers.formatUnits(before, t.dec)} -> ${ethers.formatUnits(after, t.dec)} (expect +${t.faucetAmount})`);
  summary.mints[sym] = { status: 'ok', tx: tx.hash, block: rc.blockNumber, before: before.toString(), after: after.toString() };
}

// --- 2. Smoke swap: 10 tUSDT -> tWHSK ---
const usdt = new ethers.Contract(TOKENS.tUSDT.addr, ERC20_ABI, wallet);
const whsk = new ethers.Contract(TOKENS.tWHSK.addr, ERC20_ABI, wallet);
const amountIn = 10_000_000n; // 10 tUSDT (6 dec)
const usdtBal = await usdt.balanceOf(wallet.address);
if (usdtBal < amountIn) {
  console.log('SKIP swap: tUSDT balance too low:', ethers.formatUnits(usdtBal, 6));
} else {
  const quoter = new ethers.Contract(QUOTER, QUOTER_ABI, provider);
  const [quoted] = await quoter.quoteExactInputSingle.staticCall(
    TOKENS.tUSDT.addr, TOKENS.tWHSK.addr, 3000, amountIn, 0,
  );
  const amountOutMin = (quoted * 95n) / 100n;
  console.log(`Quote: 10 tUSDT -> ${ethers.formatUnits(quoted, 18)} tWHSK (min out 95%: ${ethers.formatUnits(amountOutMin, 18)})`);

  const allowance = await usdt.allowance(wallet.address, ROUTER);
  if (allowance < amountIn) {
    const atx = await usdt.approve(ROUTER, amountIn);
    console.log('approve sent', atx.hash);
    await atx.wait(1);
  }
  const router = new ethers.Contract(ROUTER, ROUTER_ABI, wallet);
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const params = {
    tokenIn: TOKENS.tUSDT.addr,
    tokenOut: TOKENS.tWHSK.addr,
    fee: 3000,
    recipient: wallet.address,
    deadline,
    amountIn,
    amountOutMinimum: amountOutMin,
    sqrtPriceLimitX96: 0,
  };
  // simulate the swap call
  try {
    await router.exactInputSingle.staticCall(params);
  } catch (e) {
    console.log('swap simulation REVERTED, aborting swap. reason:', e?.reason ?? e?.message ?? e);
    summary.swap = { status: 'sim-revert' };
  }
  if (!summary.swap) {
    const stx = await router.exactInputSingle(params);
    console.log('swap sent', stx.hash);
    const src = await stx.wait(1);
    const usdtAfter = await usdt.balanceOf(wallet.address);
    const whskAfter = await whsk.balanceOf(wallet.address);
    console.log(`swap confirmed block ${src.blockNumber}; tUSDT ${ethers.formatUnits(usdtBal, 6)} -> ${ethers.formatUnits(usdtAfter, 6)}; tWHSK ${ethers.formatUnits(whskAfter, 18)}`);
    summary.swap = { status: 'ok', tx: stx.hash, block: src.blockNumber, quotedOut: quoted.toString(), tUsdtAfter: usdtAfter.toString(), tWhskAfter: whskAfter.toString() };
  }
}

console.log('=== SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
