// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentVault — on-chain risk-capped vault for the HSK Agent Trader.
/// @notice Holds testnet funds and only lets the owner (the agent operator)
/// execute swaps through the HSKSwap router, within hard caps.
/// All caps are enforced on-chain so a rogue or buggy agent cannot drain
/// the vault: max trade size, daily volume cap, and an emergency pause.
contract AgentVault {
    address public immutable owner;
    address public immutable router; // HSKSwap SwapRouter02 (testnet)

    uint256 public maxTradeUsdt; // max notional per trade, tUSDT 6 decimals
    uint256 public dailyCapUsdt; // max notional per UTC day, tUSDT 6 decimals
    uint256 public spentTodayUsdt;
    uint256 public dayStart; // unix day index of the current accounting day
    bool public paused;

    event Executed(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);
    event CapsUpdated(uint256 maxTradeUsdt, uint256 dailyCapUsdt);
    event Paused(bool paused);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

    error NotOwner();
    error PausedVault();
    error OverMaxTrade();
    error OverDailyCap();
    error SwapFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address _router, uint256 _maxTradeUsdt, uint256 _dailyCapUsdt) {
        owner = msg.sender;
        router = _router;
        maxTradeUsdt = _maxTradeUsdt;
        dailyCapUsdt = _dailyCapUsdt;
        dayStart = block.timestamp / 1 days;
    }

    receive() external payable {}

    function setCaps(uint256 _maxTradeUsdt, uint256 _dailyCapUsdt) external onlyOwner {
        maxTradeUsdt = _maxTradeUsdt;
        dailyCapUsdt = _dailyCapUsdt;
        emit CapsUpdated(_maxTradeUsdt, _dailyCapUsdt);
    }

    function setPaused(bool _paused) external onlyOwner {
        paused = _paused;
        emit Paused(_paused);
    }

    /// @dev Rolls the daily accounting window. Called by the agent before trading.
    function _rollDay() internal {
        uint256 today = block.timestamp / 1 days;
        if (today != dayStart) {
            dayStart = today;
            spentTodayUsdt = 0;
        }
    }

    /// @notice Execute a swap through the router. Only the owner (agent) may call.
    /// @dev TODO (Kiro): implement exact-input swap via SwapRouter02 with
    /// slippage protection (amountOutMinimum from Quoter), token approvals,
    /// and cap accounting in tUSDT notional.
    function executeSwap(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOutMinimum
    ) external onlyOwner returns (uint256 amountOut) {
        if (paused) revert PausedVault();
        _rollDay();
        // TODO: convert amountIn to tUSDT notional and enforce caps.
        // TODO: approve router, call exactInputSingle, verify amountOut.
        revert SwapFailed(); // placeholder — implement in build task
    }

    function withdraw(address token, uint256 amount, address to) external onlyOwner {
        // TODO: transfer ERC-20 `token` to `to`.
        emit Withdrawn(to, amount);
    }
}
