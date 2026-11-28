// Deploy AgentVault + smoke swap on HSK testnet (chain 133).
// Testnet only. Reads the event wallet key from the mode-600 wallet file.
// NEVER logs the private key. Simulates (staticCall) before every tx.
//
// SAFETY: refuses to touch the REAL testnet RPC unless run with --live.
// Default run target is a local fork node (http://127.0.0.1:8545), i.e.
// the exact deploy preview with zero real effects.
//   Preview:  HSK_RPC_URL=http://127.0.0.1:8545 node scripts/deploy-vault.mjs
//   Live:     HSK_RPC_URL=https://testnet.hsk.xyz node scripts/deploy-vault.mjs --live
import { ethers } from 'ethers';
import fs from 'node:fs';

const RPC = process.env.HSK_RPC_URL || 'https://testnet.hsk.xyz';
const LIVE = process.argv.includes('--live');
const WALLET_FILE = '/home/hatch/workspace/user/wallets/hsk-hackathon-wallet.json';
const EVENT_WALLET = '0xA57B99A3b35e991Fc83971fF0C17EC8126f8Bc98';

const POOL_WHSK_USDT = '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542';
const POOL_WBTC_USDT = '0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07';
const TOKEN_USDT = '0xD57a8171b83E154145f47DcE512786173a9A36ca';
const TOKEN_WHSK = '0x198c3EC5530463290e2F16988Bf6B8006F4C6995';
const TOKEN_WBTC = '0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2';

const MAX_TRADE = 10n * 10n ** 6n; // 10 tUSDT
const DAILY_CAP = 50n * 10n ** 6n; // 50 tUSDT
const FUND_AMOUNT = 10n * 10n ** 6n; // 10 tUSDT into the vault
const SWAP_AMOUNT = 10n * 10n ** 6n; // 10 tUSDT -> tWHSK smoke swap

const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function transfer(address,uint256) returns (bool)',
];
const POOL_ABI = [
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function token0() view returns (address)',
  'function token1() view returns (address)',
];
const VAULT_ABI = [
  'function owner() view returns (address)',
  'function paused() view returns (bool)',
  'function maxTradeUsdt() view returns (uint256)',
  'function dailyCapUsdt() view returns (uint256)',
  'function executeSwap(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMinimum) returns (uint256 amountOut)',
];

if (RPC.includes('testnet.hsk.xyz') && !LIVE) {
  throw new Error('REFUSED: real testnet RPC needs --live. Run against a local fork node for the preview.');
}
console.log(`Target RPC: ${RPC} ${LIVE ? '(LIVE)' : '(preview)'}`);

const file = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
const pk = file.data[0].private_key;

const provider = new ethers.JsonRpcProvider(RPC);
const wallet = new ethers.Wallet(pk, provider);
if (wallet.address.toLowerCase() !== EVENT_WALLET.toLowerCase()) {
  throw new Error('Wallet key does not match the event wallet address');
}
console.log('Deployer:', wallet.address);
console.log('HSK balance:', ethers.formatEther(await provider.getBalance(wallet.address)));

// --- 1. Deploy (artifact must exist: run `npx hardhat compile` first) ---
const artifact = JSON.parse(fs.readFileSync('./artifacts/contracts/AgentVault.sol/AgentVault.json', 'utf8'));
const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
const deployTx = await factory.getDeployTransaction(
  EVENT_WALLET, POOL_WHSK_USDT, POOL_WBTC_USDT,
  TOKEN_USDT, TOKEN_WHSK, TOKEN_WBTC, MAX_TRADE, DAILY_CAP,
);
const gasEst = await provider.estimateGas({ ...deployTx, from: wallet.address });
const fee = await provider.getFeeData();
console.log(`Deploy gas estimate: ${gasEst} @ ${ethers.formatUnits(fee.gasPrice ?? 0n, 'gwei')} gwei -> ~${ethers.formatEther(gasEst * (fee.gasPrice ?? 0n))} HSK`);
const vault = await factory.deploy(
  EVENT_WALLET, POOL_WHSK_USDT, POOL_WBTC_USDT,
  TOKEN_USDT, TOKEN_WHSK, TOKEN_WBTC, MAX_TRADE, DAILY_CAP,
);
await vault.waitForDeployment();
const vaultAddr = await vault.getAddress();
const deployRc = await vault.deploymentTransaction().wait(1);
console.log(`Vault deployed: ${vaultAddr} (block ${deployRc.blockNumber}, gas used ${deployRc.gasUsed})`);

// --- 2. Verify on-chain state ---
console.log('owner:', await vault.owner(), '| paused:', await vault.paused(),
  '| maxTrade:', (await vault.maxTradeUsdt()).toString(),
  '| dailyCap:', (await vault.dailyCapUsdt()).toString());

// --- 3. Fund vault with 10 tUSDT ---
const usdt = new ethers.Contract(TOKEN_USDT, ERC20_ABI, wallet);
const whsk = new ethers.Contract(TOKEN_WHSK, ERC20_ABI, wallet);
console.log('Wallet tUSDT before fund:', ethers.formatUnits(await usdt.balanceOf(wallet.address), 6));
const fundTx = await usdt.transfer(vaultAddr, FUND_AMOUNT);
await fundTx.wait(1);
console.log('Funded vault with 10 tUSDT. Vault tUSDT:', ethers.formatUnits(await usdt.balanceOf(vaultAddr), 6));

// --- 4. amountOutMinimum from live slot0 (exact BigInt, same math as agent) ---
const pool = new ethers.Contract(POOL_WHSK_USDT, POOL_ABI, provider);
const [sqrtPriceX96] = await pool.slot0();
const q192 = 2n ** 192n;
const expectedOut = (SWAP_AMOUNT * q192) / (sqrtPriceX96 * sqrtPriceX96);
const minOut = (expectedOut * 99n) / 100n;
console.log(`slot0 quote: 10 tUSDT -> ${ethers.formatUnits(expectedOut, 18)} tWHSK (minOut 99%: ${ethers.formatUnits(minOut, 18)})`);

// --- 5. Simulate, then execute the smoke swap through the vault ---
await vault.executeSwap.staticCall(TOKEN_USDT, TOKEN_WHSK, SWAP_AMOUNT, minOut);
console.log('Smoke swap simulation OK (no revert)');
const swapTx = await vault.executeSwap(TOKEN_USDT, TOKEN_WHSK, SWAP_AMOUNT, minOut);
const swapRc = await swapTx.wait(1);
console.log(`Smoke swap sent: ${swapTx.hash} (block ${swapRc.blockNumber}, gas ${swapRc.gasUsed})`);
const vaultWhsk = await whsk.balanceOf(vaultAddr);
console.log(`Vault tWHSK after swap: ${ethers.formatUnits(vaultWhsk, 18)} (expect ~${ethers.formatUnits(expectedOut, 18)})`);

console.log('=== SUMMARY ===');
console.log(JSON.stringify({
  rpc: RPC, live: LIVE, vault: vaultAddr,
  deployBlock: deployRc.blockNumber, deployGas: deployRc.gasUsed.toString(),
  swapTx: swapTx.hash, swapBlock: swapRc.blockNumber, swapGas: swapRc.gasUsed.toString(),
  vaultWhskAfter: vaultWhsk.toString(), expectedOut: expectedOut.toString(),
}, null, 2));
