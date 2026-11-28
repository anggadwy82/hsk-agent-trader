# Kiro build brief — HSK Agent Trader (first task)

You are working in the repo `hsk-agent-trader`, a new open-source project for
the HSK Chain Horizon Hackathon Seoul (track: AI Agent Trading, submit
deadline 3 Dec 2026 11:00 WIB). All facts below are verified on-chain
28 Nov 2026; do not invent contract addresses — use exactly these.

## Chain (HSK testnet)
- Chain ID 133, RPC https://testnet.hsk.xyz, explorer https://testnet-explorer.hskchain.net
- HSKSwap (Uniswap V3 fork): Factory 0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0,
  SwapRouter02 0xa6914E66690c6794244B5f66a09eAEbf66254237,
  Quoter 0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC
- Pools (fee 0.3%): WHSK/tUSDT 0x840fa6e439F52cEa60dABec8BBB820DE80dDb542,
  WBTC/tUSDT 0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07
- Tokens: tUSDT 0xD57a8171b83E154145f47DcE512786173a9A36ca (6 dec),
  tWBTC 0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2 (8 dec),
  tWHSK 0x198c3EC5530463290e2F16988Bf6B8006F4C6995 (18 dec)
- Supra pull oracle 0x443A0f4Da5d2fdC47de3eeD45Af41d399F0E5702
- Event wallet (operator EOA, testnet only): 0xA57B99A3b35e991Fc83971fF0C17EC8126f8Bc98

## Honest constraint
Testnet pools have no organic traders (liquidity is seeded only). Design the
strategy explicitly against the Supra oracle price and say so in the README
and demo — never claim sustained profitability on a non-existent market.

## Build tasks (in order)
1. Fix `poolPriceFromSqrtPriceX96` in agent/index.mjs — exact decimal-safe
   math with BigInt, plus a unit test proving it against the recon prices
   (WHSK $0.0869, WBTC $77,178 at 28 Nov 02:46 UTC).
2. Implement the monitor loop: poll both pools every 15s, fetch the Supra
   oracle reference price, compute spread in bps, log JSON lines to
   `journal/`, and print a human-readable line per poll.
3. Implement the strategy: trade only when |spread| >= MIN_SPREAD_BPS
   (default 50), size = TRADE_SIZE_TUSDT, max MAX_DAILY_TRADES per day.
   In DRY_RUN mode (default) log the would-be trade; never send a tx.
4. Complete `contracts/AgentVault.sol`: exactInputSingle swap via the
   router with Quoter-based amountOutMinimum (slippage guard), ERC-20
   approvals, tUSDT-notional cap accounting (maxTrade + daily cap),
   withdraw function. Add a Hardhat test that proves: over-cap trade
   reverts, non-owner cannot execute, paused vault reverts.
5. Wire `ui/index.html` to live data: read pool prices via RPC and render
   positions/PnL from `journal/` (serve the journal as JSON).
6. Run `npm install`, `npx hardhat compile`, `npx hardhat test`, and
   `node agent/monitor.mjs` once to prove the monitor reads live prices.
   Report every command result honestly; if something fails, fix it or
   say so — do not fake a pass.

## Rules
- Testnet only. Never touch mainnet, never ask for or print private keys.
- Do not change the repo name, license, or the verified addresses above.
- Keep the code simple and readable — this is a hackathon demo, not a hedge fund.
