require("@nomicfoundation/hardhat-ethers");

const hardhatConfig = {
  solidity: {
    version: '0.8.24',
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      viaIR: true,
    },
  },
  networks: {
    hardhat: {
      // Fork of HSK testnet for local swap verification (no real txs).
      forking: {
        url: process.env.HSK_RPC_URL || 'https://testnet.hsk.xyz',
      },
    },
    hsk: {
      url: process.env.HSK_RPC_URL || 'https://testnet.hsk.xyz',
      chainId: 133,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
    local: {
      url: 'http://127.0.0.1:8545',
      chainId: 31337,
    },
  },
  paths: {
    sources: './contracts',
    tests: './test',
    cache: './cache',
    artifacts: './artifacts',
  },
  mocha: {
    timeout: 100000,
  },
};

module.exports = hardhatConfig;
