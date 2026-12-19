// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice 6-decimal token whose transfers to `blocked` revert (models a blocklisted account).
contract RevertingToken is ERC20 {
    error BlockedRecipient(address account);

    address public blocked;

    constructor() ERC20("Reverting Token", "REV") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function setBlocked(address account) external {
        blocked = account;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blocked != address(0) && to == blocked) revert BlockedRecipient(to);
        super._update(from, to, value);
    }
}
