# HSK Agent Trader

Autonomous AI trading agent on **HSK Chain testnet** — built for the
[HSK Chain Horizon Hackathon Seoul](https://dorahacks.io/hackathon/hskchainseoul/detail)
(track: **AI Agent Trading**).

The agent monitors the WHSK/tUSDT and WBTC/tUSDT pools on **HSKSwap**
(Uniswap V3 fork), compares pool prices against the **Supra oracle**,
and executes swaps autonomously through an on-chain **AgentVault**
with hard risk caps (max trade size, daily cap, stop-loss).

> Honest note: HSK testnet pools have no organic traders — liquidity is
> seeded only. The strategy is explicitly designed against the Supra
> oracle price (the same honest approach as the Flow project), and the
> demo does not claim sustained profitability on a market that does not
> exist yet.

## Architecture

```
┌─────────────┐   RPC (chain 133)   ┌──────────────────┐
│  Agent       │ ──────────────────▶ │  HSKSwap         │
│  (Node.js)   │  slot0 / liquidity  │  WHSK/tUSDT pool │
│  monitor →   │  Supra oracle       │  WBTC/tUSDT pool │
│  signal →    │                     └──────────────────┘
│  execute     │   signed tx (event wallet)
└──────┬──────┘
       │ deposit / withdraw / execute
       ▼
┌─────────────┐
│ AgentVault  │  on-chain caps: maxTrade, dailyCap, stopLoss,
│ (Solidity)  │  owner-only execution, emergency pause
└─────────────┘
       ▲ read positions / PnL
┌─────────────┐
│ Dashboard   │  static UI: positions, PnL, trade journal,
│ (web)       │  risk controls (size, frequency, appetite)
└─────────────┘
```

## HSK testnet facts (verified on-chain 28 Nov 2026)

| Item | Value |
|---|---|
| Chain ID | **133** (0x85) |
| RPC | https://testnet.hsk.xyz |
| Explorer | https://testnet-explorer.hskchain.net |
| Faucet (gas) | https://faucet.hsk.xyz — 1 HSK / 24h / address, Google Captcha |
| HSKSwap Factory | `0x2dC2c21D1049F786C535bF9d45F999dB5474f3A0` |
| SwapRouter02 | `0xa6914E66690c6794244B5f66a09eAEbf66254237` |
| Quoter | `0x73820d9eE5Bf1BfcD429580320FC7A374E8fa1cC` |
| NonfungiblePositionManager | `0x73dEc6bfa6751509b08480bd97f54b874E3b20e8` |
| WHSK/tUSDT pool (0.3%) | `0x840fa6e439F52cEa60dABec8BBB820DE80dDb542` — $0.0869/WHSK at recon |
| WBTC/tUSDT pool (0.3%) | `0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07` — $77,178/WBTC at recon |
| tUSDT (6 dec) | `0xD57a8171b83E154145f47DcE512786173a9A36ca` |
| tWBTC (8 dec) | `0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2` |
| tWHSK (18 dec) | `0x198c3EC5530463290e2F16988Bf6B8006F4C6995` |
| Supra pull oracle | `0x443A0f4Da5d2fdC47de3eeD45Af41d399F0E5702` |

Full recon: `../hsk-testnet-recon.md` (in the workspace; not part of this repo).

## Quickstart

```bash
cp .env.example .env   # fill EVENT_WALLET_PRIVATE_KEY (testnet only!)
npm install
npm run agent          # monitor + trade loop (dry-run by default)
npm run ui             # serve dashboard on http://localhost:8080
```

Set `DRY_RUN=false` only after a successful smoke-test swap.

## Project status

- [x] Testnet recon (RPC, faucet, HSKSwap, Supra) — verified on-chain
- [ ] Faucet claim (1 HSK, user does the captcha) + test-token mint
- [ ] Smoke-test swap via SwapRouter02
- [ ] AgentVault contract + deploy to testnet
- [ ] Agent strategy (oracle-spread signals + risk caps)
- [ ] Dashboard (positions, PnL, controls)
- [ ] Demo video + DoraHacks Submit Build (deadline **3 Dec 2026 11:00 WIB**)

## Hackathon

- Event: HSK Chain Horizon Hackathon Seoul (DoraHacks)
- Track: AI Agent Trading — prize pool 6,000 USDT (1st 3,000 / 2nd 2,000 / 3rd 1,000)
- Submit deadline: **3 Dec 2026 11:00 WIB** · Demo Day 5 Dec · Winners 6 Dec
- Rules: new project, open source, deploy on HSK testnet; finalists must deploy contracts to HSK mainnet to claim prizes.

## License

MIT
