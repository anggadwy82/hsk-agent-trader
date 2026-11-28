// Fork test (VERIFICATION ONLY, written by Muse — not by Kiro).
// Runs against a FORK of HSK testnet (https://testnet.hsk.xyz).
// No real txs: everything executes on the local fork.
import { expect } from 'chai';
import pkg from 'hardhat';
const { ethers, network } = pkg;

const POOL_WHSK_USDT = '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542';
const POOL_WBTC_USDT = '0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07';
const TOKEN_USDT = '0xD57a8171b83E154145f47DcE512786173a9A36ca';
const TOKEN_WHSK = '0x198c3EC5530463290e2F16988Bf6B8006F4C6995';
const TOKEN_WBTC = '0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2';

const POOL_ABI = [
  'function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function token0() external view returns (address)',
  'function token1() external view returns (address)',
];
const ERC20_ABI = [
  'function faucet() external',
  'function balanceOf(address) external view returns (uint256)',
  'function transfer(address,uint256) external returns (bool)',
];

describe('AgentVault FORK (HSK testnet)', function () {
  it('notional: 115 tWHSK == ~10e6 tUSDT (within 1%) via real pool slot0', async function () {
    const [owner] = await ethers.getSigners();
    const AgentVault = await ethers.getContractFactory('AgentVault');
    const vault = await AgentVault.deploy(
      owner.address, POOL_WHSK_USDT, POOL_WBTC_USDT,
      TOKEN_USDT, TOKEN_WHSK, TOKEN_WBTC,
      ethers.parseUnits('1000000', 6), ethers.parseUnits('10000000', 6)
    );
    await vault.waitForDeployment();

    const notional = await vault.toUsdtNotional(TOKEN_WHSK, ethers.parseUnits('115', 18));
    console.log('      toUsdtNotional(115 WHSK) =', notional.toString(), '(expect ~10000000)');
    const expected = 10n * 10n ** 6n;
    const diff = notional > expected ? notional - expected : expected - notional;
    expect(Number((diff * 100n) / expected)).to.be.lte(1); // within 1%
  });

  it('swap: 10 tUSDT -> ~115 tWHSK through the vault on the fork', async function () {
    const [owner] = await ethers.getSigners();
    const AgentVault = await ethers.getContractFactory('AgentVault');
    const vault = await AgentVault.deploy(
      owner.address, POOL_WHSK_USDT, POOL_WBTC_USDT,
      TOKEN_USDT, TOKEN_WHSK, TOKEN_WBTC,
      ethers.parseUnits('1000000', 6), ethers.parseUnits('10000000', 6)
    );
    await vault.waitForDeployment();
    const vaultAddr = await vault.getAddress();

    // Fund the vault: faucet() 1000 tUSDT to owner, transfer 10 to vault
    const usdt = await ethers.getContractAt(ERC20_ABI, TOKEN_USDT);
    await usdt.faucet();
    await usdt.transfer(vaultAddr, ethers.parseUnits('10', 6));

    // amountOutMinimum off-chain from live slot0, 1% slippage
    const pool = await ethers.getContractAt(POOL_ABI, POOL_WHSK_USDT);
    const [sqrtPriceX96] = await pool.slot0();
    const t0 = await pool.token0();
    // price = token1/token0 raw; WHSK is token0, USDT is token1
    const q192 = 2n ** 192n;
    const priceRaw = (sqrtPriceX96 * sqrtPriceX96) / q192; // USDT-raw per WHSK-raw (scaled by 2^192? no: raw ratio)
    // expected WHSK out for 10 USDT: 10e6 USDT-raw / price_raw(USDT-raw per WHSK-raw)
    // price_raw here = sqrtPrice^2/2^192 as a raw ratio (no scaling) — use BigInt math:
    // out = amountIn * 2^192 / sqrtPrice^2, adjusted for decimals: USDT 6dec -> WHSK 18dec
    const amountIn = 10n * 10n ** 6n;
    // out(WHSK-raw) = amountIn(USDT-raw) / price(USDT-raw per WHSK-raw)
    //               = amountIn * 2^192 / sqrtPriceX96^2   (no decimal adjustment:
    //                 the raw ratio already carries the 6-vs-18 decimals)
    const outRaw = (amountIn * q192) / (sqrtPriceX96 * sqrtPriceX96);
    const minOut = (outRaw * 99n) / 100n;
    console.log('      expected WHSK out ~', outRaw.toString(), ' minOut', minOut.toString());

    const whsk = await ethers.getContractAt(ERC20_ABI, TOKEN_WHSK);
    const before = await whsk.balanceOf(vaultAddr);
    const tx = await vault.executeSwap(TOKEN_USDT, TOKEN_WHSK, amountIn, minOut);
    const receipt = await tx.wait();
    const after = await whsk.balanceOf(vaultAddr);
    const received = after - before;
    console.log('      vault received WHSK:', received.toString());

    // Parse Executed event amountOut
    for (const log of receipt.logs) {
      try {
        const parsed = vault.interface.parseLog(log);
        if (parsed && parsed.name === 'Executed') {
          console.log('      Executed event amountOut:', parsed.args.amountOut.toString());
        }
      } catch { /* not our event */ }
    }

    const diff = received > outRaw ? received - outRaw : outRaw - received;
    expect(Number((diff * 100n) / outRaw)).to.be.lte(5); // within 5% of slot0 quote
    expect(received >= minOut).to.equal(true);
  });
});
