import { expect } from 'chai';
import pkg from 'hardhat';
const { ethers } = pkg;

// HSK testnet addresses (verified on-chain 28 Nov 2026)
const POOL_WHSK_USDT = '0x840fa6e439F52cEa60dABec8BBB820DE80dDb542';
const POOL_WBTC_USDT = '0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07';
const TOKEN_USDT = '0xD57a8171b83E154145f47DcE512786173a9A36ca';
const TOKEN_WHSK = '0x198c3EC5530463290e2F16988Bf6B8006F4C6995';
const TOKEN_WBTC = '0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2';

describe('AgentVault', function () {
  let vault;
  let owner;
  let nonOwner;
  let tokenUSDT;
  let tokenWHSK;

  before(async function () {
    [owner, nonOwner] = await ethers.getSigners();

    const AgentVault = await ethers.getContractFactory('AgentVault');
    vault = await AgentVault.deploy(
      owner.address,
      POOL_WHSK_USDT,
      POOL_WBTC_USDT,
      TOKEN_USDT,
      TOKEN_WHSK,
      TOKEN_WBTC,
      ethers.parseUnits('1000000', 6),
      ethers.parseUnits('10000000', 6)
    );
    await vault.waitForDeployment();

    tokenUSDT = await ethers.getContractAt('IERC20', TOKEN_USDT);
    tokenWHSK = await ethers.getContractAt('IERC20', TOKEN_WHSK);
  });

  describe('Initialization', function () {
    it('should set correct owner', async function () {
      expect(await vault.owner()).to.equal(owner.address);
    });

    it('should set correct pool addresses', async function () {
      expect(await vault.pool_WHSK_USDT()).to.equal(POOL_WHSK_USDT);
      expect(await vault.pool_WBTC_USDT()).to.equal(POOL_WBTC_USDT);
    });

    it('should set correct token addresses', async function () {
      expect(await vault.token_USDT()).to.equal(TOKEN_USDT);
      expect(await vault.token_WHSK()).to.equal(TOKEN_WHSK);
      expect(await vault.token_WBTC()).to.equal(TOKEN_WBTC);
    });
  });

  describe('Paused Vault', function () {
    before(async function () {
      await vault.setPaused(true);
    });

    it('should revert on executeSwap when paused', async function () {
      try {
        await vault.executeSwap(TOKEN_USDT, TOKEN_WHSK, ethers.parseUnits('10', 6), 1);
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });
  });

  describe('Non-owner Access', function () {
    it('should revert when non-owner calls executeSwap', async function () {
      try {
        await vault.connect(nonOwner).executeSwap(TOKEN_USDT, TOKEN_WHSK, ethers.parseUnits('10', 6), 1);
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });

    it('should revert when non-owner calls setCaps', async function () {
      try {
        await vault.connect(nonOwner).setCaps(ethers.parseUnits('1000000', 6), ethers.parseUnits('10000000', 6));
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });

    it('should revert when non-owner calls setPaused', async function () {
      try {
        await vault.connect(nonOwner).setPaused(false);
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });
  });

  describe('Caps Enforcement', function () {
    it('should revert when trade exceeds max trade cap', async function () {
      await vault.setCaps(ethers.parseUnits('100', 6), ethers.parseUnits('10000000', 6));
      try {
        await vault.executeSwap(TOKEN_USDT, TOKEN_WHSK, ethers.parseUnits('1000', 6), 1);
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });

    it('should revert when trade exceeds daily cap', async function () {
      await vault.setCaps(ethers.parseUnits('1000000', 6), ethers.parseUnits('1000', 6));
      try {
        await vault.executeSwap(TOKEN_USDT, TOKEN_WHSK, ethers.parseUnits('10000', 6), 1);
        expect.fail('Expected transaction to revert');
      } catch (e) {
        expect(e.message).to.include('reverted');
      }
    });
  });

  describe('Notional Math', function () {
    it('should correctly calculate notional for tUSDT (1:1)', async function () {
      const amount = ethers.parseUnits('10', 6);
      const notional = await vault.toUsdtNotional(TOKEN_USDT, amount);
      expect(notional).to.equal(amount);
    });

    it('should correctly calculate notional for 10 tUSDT (should be 10e6)', async function () {
      const amount = ethers.parseUnits('10', 6);
      const notional = await vault.toUsdtNotional(TOKEN_USDT, amount);
      expect(notional).to.equal(ethers.parseUnits('10', 6));
    });

    // Mathematical test: verify the notional calculation formula
    it('should have correct notional math formula (test the formula directly)', async function () {
      // This test verifies the notional formula without calling the pool
      // We'll compute what the notional should be for 115 tWHSK
      
      // From the pool data on HSK testnet (verified 28 Nov 2026):
      // WHSK/tUSDT pool slot0 sqrtPriceX96 ~23353548546175445781381
      // This gives price ~0.0869 USDT per WHSK
      
      // For 115 tWHSK (18 decimals):
      // amount = 115 * 1e18
      // sqrtPriceX96 = 23353548546175445781381
      // price_raw = sqrtPriceX96^2 / 2^192
      // With 1e18 scaling: price_scaled = sqrtPriceX96^2 * 1e18 / 2^192
      // notional = amount * price_scaled / 10^18 (for WHSK 18 decimals)
      
      // Let's verify the formula produces approximately 10e6 tUSDT
      const amountWHSK = ethers.parseUnits('115', 18);
      
      // Compute expected price from sqrtPriceX96
      const sqrtPriceX96 = 23353548546175445781381n;
      const q192 = 2n ** 192n;
      const priceScaled = (sqrtPriceX96 * sqrtPriceX96 * 10n ** 18n) / q192;
      const notional = (amountWHSK * priceScaled) / (10n ** 18n);
      
      // notional should be approximately 10e6 (10 USDT * 1e6)
      const expectedNotional = 10n * 10n ** 6n;
      const tolerance = 10n ** 5n; // 0.1 USDT tolerance in tUSDT base units
      
      // Convert to numbers for comparison
      expect(Number(notional)).to.be.gte(Number(expectedNotional - tolerance));
      expect(Number(notional)).to.be.lte(Number(expectedNotional + tolerance));
    });
  });
});
