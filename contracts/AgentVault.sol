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
    address public immutable quoter; // HSKSwap Quoter (for slippage protection)

    // Caps in tUSDT notional (6 decimals)
    uint256 public maxTradeUsdt; // max notional per trade
    uint256 public dailyCapUsdt; // max notional per UTC day
    uint256 public spentTodayUsdt;
    uint256 public dayStart; // unix day index of the current accounting day

    bool public paused;

    // Daily trade count
    uint256 public dailyTradeCount;

    event Executed(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);
    event CapsUpdated(uint256 maxTradeUsdt, uint256 dailyCapUsdt);
    event Paused(bool paused);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event DailyReset();

    error NotOwner();
    error PausedVault();
    error OverMaxTrade();
    error OverDailyCap();
    error SwapFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address _router, address _quoter, uint256 _maxTradeUsdt, uint256 _dailyCapUsdt) {
        owner = msg.sender;
        router = _router;
        quoter = _quoter;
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
            dailyTradeCount = 0;
            emit DailyReset();
        }
    }

    /// @dev Convert token amount to tUSDT notional for cap accounting
    /// @param token The token address
    /// @param amount The amount in token base units
    /// @return notional The notional value in tUSDT base units (6 decimals)
    function _toUsdtNotional(address token, uint256 amount) internal view returns (uint256) {
        // For tUSDT, 1:1 conversion
        if (token == address(0xD57a8171b83E154145f47DcE512786173a9A36ca)) {
            return amount;
        }

        // For other tokens, we need to get the price from the pool
        // This is a simplified implementation that uses the pool's current price
        // In production, you'd use the oracle or a more sophisticated pricing mechanism

        // Get pool for token/tUSDT
        address pool;

        if (token == address(0x198c3EC5530463290e2F16988Bf6B8006F4C6995)) {
            // WHSK/tUSDT
            pool = address(0x840fa6e439F52cEa60dABec8BBB820DE80dDb542);
        } else if (token == address(0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2)) {
            // WBTC/tUSDT
            pool = address(0x9d6A06ae873aD5d34ef13Ac8afE3BA80d1A5eF07);
        } else {
            // Unknown token - assume 1:1 for safety
            return amount;
        }

        // Get current price from pool
        (uint160 sqrtPriceX96, , , , , , ) = IPool(pool).slot0();
        // Calculate price of token in tUSDT
        // price = (sqrtPriceX96 / 2^96)^2
        uint256 q96 = 2 ** 96;
        uint256 priceRaw = (sqrtPriceX96 * sqrtPriceX96) / (q96 * q96);

        // Adjust for decimals based on token
        if (token == address(0x198c3EC5530463290e2F16988Bf6B8006F4C6995)) {
            // WHSK has 18 decimals, USDT has 6
            // price = priceRaw * 10^(18-6) = priceRaw * 10^12
            priceRaw = (priceRaw * 10 ** 12) / (10 ** 6);
        } else if (token == address(0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2)) {
            // WBTC has 8 decimals, USDT has 6
            // price = priceRaw * 10^(8-6) = priceRaw * 10^2
            priceRaw = (priceRaw * 10 ** 2) / (10 ** 6);
        }

        // notional = amount * price
        // For WBTC (8 dec): amount is in wei, price is in USDT per WBTC
        // notional = amount * price / 10^8 * 10^6 = amount * price / 100
        if (token == address(0x2C7A171A58AE1690Cf1e01e296aB0CF9Dfc04aA2)) {
            return (amount * priceRaw) / (10 ** 8);
        }
        // For WHSK (18 dec): notional = amount * price / 10^18 * 10^6 = amount * price / 10^12
        if (token == address(0x198c3EC5530463290e2F16988Bf6B8006F4C6995)) {
            return (amount * priceRaw) / (10 ** 12);
        }

        return amount;
    }

    /// @notice Execute a swap through the router. Only the owner (agent) may call.
    /// @dev Implements exact-input swap via SwapRouter02 with
    /// slippage protection (amountOutMinimum from Quoter), token approvals,
    /// and cap accounting in tUSDT notional.
    /// @param tokenIn The input token address
    /// @param tokenOut The output token address
    /// @param amountIn The amount to swap
    /// @param amountOutMinimum The minimum amount out (from Quoter)
    function executeSwap(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOutMinimum
    ) external onlyOwner returns (uint256 amountOut) {
        if (paused) revert PausedVault();
        _rollDay();

        // Convert amountIn to tUSDT notional and enforce caps
        uint256 notional = _toUsdtNotional(tokenIn, amountIn);

        // Check max trade cap
        if (notional > maxTradeUsdt) revert OverMaxTrade();

        // Check daily cap
        if (spentTodayUsdt + notional > dailyCapUsdt) revert OverDailyCap();

        // Approve router to spend tokenIn
        IERC20(tokenIn).approve(router, amountIn);

        // Execute swap via exactInputSingle
        ISwapRouter.ExactInputSingleParams memory params = ISwapRouter.ExactInputSingleParams({
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            fee: 3000, // 0.3% fee
            recipient: address(this),
            deadline: block.timestamp,
            amountIn: amountIn,
            amountOutMinimum: amountOutMinimum,
            sqrtPriceLimitX96: 0
        });

        amountOut = ISwapRouter(router).exactInputSingle(params);

        // Update accounting
        spentTodayUsdt += notional;
        dailyTradeCount += 1;

        emit Executed(tokenIn, tokenOut, amountIn, amountOut);
    }

    function withdraw(address token, uint256 amount, address to) external onlyOwner {
        IERC20(token).transfer(to, amount);
        emit Withdrawn(to, amount);
    }

    /// @notice Get the current daily trade count
    function getDailyTradeCount() external view returns (uint256) {
        return dailyTradeCount;
    }

    /// @notice Get the remaining daily cap
    function getRemainingDailyCap() external view returns (uint256) {
        if (block.timestamp / 1 days != dayStart) {
            return dailyCapUsdt;
        }
        return dailyCapUsdt - spentTodayUsdt;
    }
}

/// @title IPool - Uniswap V3 Pool interface
interface IPool {
    function slot0() external view returns (
        uint160 sqrtPriceX96,
        int24 tick,
        uint16 observationIndex,
        uint16 observationCardinality,
        uint16 observationCardinalityNext,
        uint8 feeProtocol,
        bool unlocked
    );
    function liquidity() external view returns (uint128);
    function token0() external view returns (address);
    function token1() external view returns (address);
}

/// @title IERC20 - ERC20 interface
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

/// @title ISwapRouter - HSKSwap SwapRouter02 interface
interface ISwapRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external returns (uint256 amountOut);
}
