// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract AgentVault {
    address public immutable owner;
    address public immutable pool_WHSK_USDT;
    address public immutable pool_WBTC_USDT;
    address public immutable token_USDT;
    address public immutable token_WHSK;
    address public immutable token_WBTC;
    uint256 public maxTradeUsdt;
    uint256 public dailyCapUsdt;
    uint256 public spentTodayUsdt;
    uint256 public dayStart;
    bool public paused;
    uint256 public dailyTradeCount;

    event Executed(address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);
    event CapsUpdated(uint256 maxTradeUsdt, uint256 dailyCapUsdt);
    event Paused(bool paused);
    event Withdrawn(address indexed to, uint256 amount);
    event DailyReset();

    error NotOwner();
    error PausedVault();
    error OverMaxTrade();
    error OverDailyCap();
    error SwapFailed();
    error InvalidPool();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(
        address _owner,
        address _pool_WHSK_USDT,
        address _pool_WBTC_USDT,
        address _token_USDT,
        address _token_WHSK,
        address _token_WBTC,
        uint256 _maxTradeUsdt,
        uint256 _dailyCapUsdt
    ) {
        owner = _owner;
        pool_WHSK_USDT = _pool_WHSK_USDT;
        pool_WBTC_USDT = _pool_WBTC_USDT;
        token_USDT = _token_USDT;
        token_WHSK = _token_WHSK;
        token_WBTC = _token_WBTC;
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

    function _rollDay() internal {
        uint256 today = block.timestamp / 1 days;
        if (today != dayStart) {
            dayStart = today;
            spentTodayUsdt = 0;
            dailyTradeCount = 0;
            emit DailyReset();
        }
    }

    function toUsdtNotional(address token, uint256 amount) public view returns (uint256) {
        if (token == token_USDT) return amount;
        
        address pool;
        if (token == token_WHSK) {
            pool = pool_WHSK_USDT;
        } else if (token == token_WBTC) {
            pool = pool_WBTC_USDT;
        } else {
            revert InvalidPool();
        }
        
        (uint160 sqrtPriceX96, , , , , , ) = IPool(pool).slot0();
        uint256 q192 = 2**192;
        // Cast to uint256 BEFORE multiplying: sqrtPriceX96^2 alone is ~5.4e44
        // and * 1e18 overflows uint160 arithmetic. priceScaled = price * 1e18
        // where price = token1-raw per token0-raw. notional (USDT 6-dec) =
        // amount * price, so the divisor is always 1e18 regardless of token.
        uint256 priceScaled = (uint256(sqrtPriceX96) * uint256(sqrtPriceX96) * 10**18) / q192;
        return (amount * priceScaled) / (10**18);
    }

    function executeSwap(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOutMinimum) external onlyOwner returns (uint256 amountOut) {
        if (paused) revert PausedVault();
        _rollDay();
        
        uint256 notional = toUsdtNotional(tokenIn, amountIn);
        if (notional > maxTradeUsdt) revert OverMaxTrade();
        if (spentTodayUsdt + notional > dailyCapUsdt) revert OverDailyCap();
        
        address pool;
        if (tokenIn == token_USDT || tokenOut == token_USDT) {
            if (tokenIn == token_WHSK || tokenOut == token_WHSK) pool = pool_WHSK_USDT;
            else if (tokenIn == token_WBTC || tokenOut == token_WBTC) pool = pool_WBTC_USDT;
            else revert InvalidPool();
        } else {
            revert InvalidPool();
        }
        
        IERC20(tokenIn).approve(pool, amountIn);
        
        (address t0, address t1) = (IPool(pool).token0(), IPool(pool).token1());
        bool zeroForOne = (tokenIn == t0);
        
        int256 amtSpec = int256(amountIn);
        // sqrtPriceLimitX96 = 0 is INVALID on Uniswap V3 ('SPL' revert):
        // zeroForOne needs limit > MIN_SQRT_RATIO, !zeroForOne < MAX_SQRT_RATIO.
        // Use the widest valid limits (no effective price cap; slippage is
        // enforced by the amountOutMinimum check below).
        uint160 priceLim = zeroForOne
            ? 4295128740 // TickMath.MIN_SQRT_RATIO + 1
            : 1461446703485210103287273058057407948127297245; // MAX_SQRT_RATIO - 1
        
        bytes32 data = bytes32(amountOutMinimum);
        bytes memory calldataBytes = abi.encodePacked(data);
        
        (int256 out0, int256 out1) = IPool(pool).swap(address(this), zeroForOne, amtSpec, priceLim, calldataBytes);
        
        // swap() returns pool-balance deltas: the token the pool SENDS has a
        // NEGATIVE delta. Negate it; uint256(negative) would wrap to ~2^256.
        if (zeroForOne) amountOut = uint256(-out1); else amountOut = uint256(-out0);
        if (amountOut < amountOutMinimum) revert SwapFailed();
        
        spentTodayUsdt += notional;
        dailyTradeCount += 1;
        
        emit Executed(tokenIn, tokenOut, amountIn, amountOut);
    }

    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata data) external {
        address pool = msg.sender;
        if (pool != pool_WHSK_USDT && pool != pool_WBTC_USDT) revert InvalidPool();
        
        (address t0, address t1) = (IPool(pool).token0(), IPool(pool).token1());
        uint256 amtOutMin = uint256(bytes32(data));
        
        address tokenToPay;
        uint256 amountToPay;
        
        if (amount0Delta > 0) {
            tokenToPay = t0;
            amountToPay = uint256(amount0Delta);
        } else {
            tokenToPay = t1;
            amountToPay = uint256(amount1Delta);
        }
        
        IERC20(tokenToPay).transfer(pool, amountToPay);
    }

    function withdraw(address token, uint256 amount, address to) external onlyOwner {
        IERC20(token).transfer(to, amount);
        emit Withdrawn(to, amount);
    }

    function getDailyTradeCount() external view returns (uint256) { return dailyTradeCount; }
    function getRemainingDailyCap() external view returns (uint256) {
        if (block.timestamp / 1 days != dayStart) return dailyCapUsdt;
        return dailyCapUsdt - spentTodayUsdt;
    }
}

interface IPool {
    function slot0() external view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked);
    function liquidity() external view returns (uint128);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes memory data) external returns (int256 amount0, int256 amount1);
}

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}
