# KIRO BRIEF — AgentVault v2: direct pool swaps (rewrite)

## Context (read first)
Project: HSK Agent Trader, repo anggadwy82/hsk-agent-trader, HSK testnet chain 133.
The v1 vault (contracts/AgentVault.sol) calls HSKSwap SwapRouter02 `exactInputSingle`
and the agent uses the Quoter. **That path is DEAD on this testnet — proven on-chain
28 Nov 2026 ~12:30 WIB, do not try to "fix" the router call:**

- SwapRouter02 `0xa6914E66690c6794244B5f66a09eAEbf66254237` (verified, real SwapRouter02)
  and Quoter `0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC` both revert with EMPTY data
  on every swap/quote, any size, both directions.
- Root cause: the HSKSwap pools were deployed with NON-canonical Uniswap V3 pool
  init code. The periphery derives pool addresses via CREATE2 with
  POOL_INIT_CODE_HASH `0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54`
  (read from the router's own verified source), giving:
  - WHSK/tUSDT -> `0x5b1d65a73ddBcb2504eA7087761D4cA071c1e0De` (empty address)
  - WBTC/tUSDT -> `0x595d3393Fb5d19162a05E8d8DCD0Da6789fe6d16` (empty address)
  while `factory.getPool()` returns the real pools:
  - WHSK/tUSDT pool `0x840fa6e439F52cEa60dABec8BBB820DE80dDb542` (fee 3000, unlocked,
    liquidity 7.44e17, holds 219,345 tUSDT + 2,524,565 tWHSK)
  - WBTC/tUSDT pool `0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07`
  Factory `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0`, router.factory() matches.
  So the router calls an empty address -> ABI decode fails -> empty revert.
  The pools themselves are HEALTHY. Only direct interaction works.
- Event wallet (testnet only): `0xA57B99A3b35e991Fc83971fF0C17EC8126f8Bc98`.
  Test-token balances proven on-chain: 1,000 tUSDT / 0.01 tWBTC / 10,000 tWHSK
  (mint txs 0x49cd8f6f..., 0x07bc9040..., 0x5a8484c7...). HSK balance ~0.0998.
  tUSDT allowance to the router is 10 tUSDT (irrelevant now — router is dead).

## Task: rewrite AgentVault for DIRECT pool swaps
1. Rewrite `contracts/AgentVault.sol`:
   - Call `IUniswapV3Pool(pool).swap()` DIRECTLY at the recorded pool addresses
     above (hardcode them; never derive via CREATE2).
   - Implement `uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes)`
     on the vault itself: verify `msg.sender` is one of the two recorded pools,
     then pay the pool the tokens owed (from vault balance).
   - `executeSwap(tokenIn, tokenOut, amountIn, amountOutMinimum)` stays owner-only,
     keeps: paused check, max-trade cap, daily cap (UTC day rollover), daily trade
     count, withdraw(), setCaps(), setPaused().
   - Compute `amountOutMinimum` inside the agent (off-chain, from live slot0 via
     `poolPriceFromSqrtPriceX96` in agent/config.mjs — already verified correct),
     NOT via the Quoter (dead). The vault takes amountOutMinimum as a parameter.
   - FIX the `_toUsdtNotional` integer-truncation bug from v1: `(sqrtPriceX96^2)/(2^96)^2`
     in uint256 truncates to 0 for these prices, so caps computed as 0 notional and
     never bind. Use scaled fixed-point math (e.g. compute with 1e18 scaling and
     divide last, or use the pool tick: price = 1.0001^tick with decimal adjustment).
     Prove the fix with a unit test that notional for 10 tUSDT == 10e6 and for
     ~115 tWHSK == ~10e6 (within 1%).
   - Keep the router/quoter addresses in comments ONLY as "do not use, proven broken".
2. Tests — MUST actually run and pass (v1's tests never ran due to an ES-module
   issue; fix the setup, e.g. hardhat.config.cjs + .cjs test files, or another
   working setup — "tests can't run" is NOT an acceptable result):
   - Over-cap trade reverts, non-owner reverts, paused vault reverts.
   - Successful swap against a FORK of HSK testnet (Hardhat fork, RPC
     https://testnet.hsk.xyz, fork the real pool 0x840f...): swap 10 tUSDT -> tWHSK
     through the vault and assert tWHSK received is within 5% of the slot0-implied
     amount (~115 tWHSK). Fund the fork test account with test tokens via the
     token `faucet()` (tUSDT `0xD57a8171b83E154145f47DcE512786173a9A36ca`,
     tWHSK `0x198c3EC5530463290e2F16988Bf6B8006F4C6995`) or by impersonating a holder.
   - Notional math test (see point 1).
3. Wire the agent: `agent/index.mjs` strategy must execute through the VAULT
   (`executeSwap`), never through the router. Keep DRY_RUN default (log only).
4. Run: `npm install`, `npx hardhat compile`, `npx hardhat test`, and the fork
   swap test. Report the exact commands + results.

## HARD RULES
- Testnet ONLY (chain 133). Never touch mainnet, never touch real funds.
- NEVER read, print, copy, or use the event wallet private key
  (`~/workspace/user/wallets/hsk-hackathon-wallet.json`). You do not need it:
  fork tests use impersonation/faucet, never the real key.
- DO NOT deploy anything to testnet. DO NOT send any transaction from the event
  wallet or any wallet. Build + local/fork tests only. Deployment is a separate
  step done by Muse with the user's explicit approval.
- Do not change the verified addresses (pools, tokens, factory, Supra oracle
  `0x443A0f4Da5d2fdC47de3eeD45Af41d399F0E5702`).
- Be honest in the final summary: what passed, what failed, what is still open.
  Do not claim a test passed if it did not run.

## Deliverable
At the end, print a short summary: files changed, test results (with counts),
fork-swap result (amounts in/out), and anything that failed or is still open.
Work in this directory only: ~/workspace/hackathons/hsk-agent-trader
