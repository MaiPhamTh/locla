// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Vm} from "forge-std/Vm.sol";

interface IArcBlocklist {
    function isBlocklisted(address account) external view returns (bool);
}

/// @notice Test double for Arc's native-coin authority system contract (0x1800...0000), which the real
/// USDC implementation calls to move native balance. Forge's EVM does not implement Arc's system
/// contracts (the node reports placeholder code `0x01`), so fork tests etch this in. It moves native
/// balances with `vm.deal` and, like the real one, reverts when either side is blocklisted; amounts are in 18-decimal native units (USDC passes 6-decimal amounts * 1e12).
contract ArcNativeCoinAuthorityMock {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function totalSupply() external pure returns (uint256) {
        return 0;
    }

    error Blocklisted(address account);

    IArcBlocklist private constant BLOCKLIST = IArcBlocklist(0x1800000000000000000000000000000000000001);

    function _check(address account) private view {
        if (BLOCKLIST.isBlocklisted(account)) revert Blocklisted(account);
    }

    function mint(address to, uint256 amount) external returns (bool) {
        _check(to);
        vm.deal(to, to.balance + amount);
        return true;
    }

    function burn(address from, uint256 amount) external returns (bool) {
        _check(from);
        vm.deal(from, from.balance - amount);
        return true;
    }

    /// @dev selector 0xbeabacc8
    function transfer(address from, address to, uint256 amount) external returns (bool) {
        _check(from); // the real system contract rejects transfers to or from a blocklisted account
        _check(to);
        uint256 fromBal = from.balance;
        require(fromBal >= amount, "native balance too low");
        vm.deal(from, fromBal - amount);
        vm.deal(to, to.balance + amount);
        return true;
    }
}

/// @notice Test double for Arc's blocklist system contract (0x1800...0001). State lives in this address'
/// own storage (slot 0 mapping), so tests can seed it with `vm.store`.
contract ArcBlocklistMock {
    mapping(address => bool) public blocked; // slot 0

    /// @dev selector 0x8e204c43
    function isBlocklisted(address account) external view returns (bool) {
        return blocked[account];
    }

    /// @dev The USDC implementation also calls 0xe5c7160b (add) and 0x31b23020 (remove) with the account.
    fallback() external {
        address account = address(uint160(uint256(bytes32(msg.data[4:36]))));
        if (msg.sig == 0xe5c7160b) blocked[account] = true;
        else if (msg.sig == 0x31b23020) blocked[account] = false;
    }
}
