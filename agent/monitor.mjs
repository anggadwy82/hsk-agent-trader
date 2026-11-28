// HSK Agent Trader — read-only pool monitor (scaffold).
// Prints live WHSK/tUSDT + WBTC/tUSDT prices from HSKSwap slot0.
// TODO (Kiro): add Supra oracle comparison + spread alerts.
import { HSK, POOL_ABI } from './index.mjs';
import { ethers } from 'ethers';

const provider = new ethers.JsonRpcProvider(HSK.rpc);
for (const [name, addr] of Object.entries(HSK.pools)) {
  const pool = new ethers.Contract(addr, POOL_ABI, provider);
  const s = await pool.slot0();
  console.log(`${name} tick=${s.tick} liquidity=${await pool.liquidity()}`);
}
