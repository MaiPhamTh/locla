// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Kismet} from "../Kismet.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {FeeOnTransferToken} from "./mocks/FeeOnTransferToken.sol";
import {RevertingToken} from "./mocks/RevertingToken.sol";
import {MerkleBuilder} from "./mocks/MerkleBuilder.sol";

/// @dev Shared fixtures for every Kismet unit-test file. Contains no test functions.
abstract contract KismetTestBase is Test {
    struct CodeSet {
        uint256 id;
        uint256[] keys;
        address[] signers;
        uint128[] amounts;
        bytes32[][] proofs;
        bytes32 root;
        uint128 total;
    }

    uint256 internal constant T0 = 1_700_000_000;
    uint128 internal constant MIN = 10_000; // 0.01 of a 6-decimal token
    bytes32 internal constant SEED = keccak256("kismet-seed");
    bytes32 internal constant EIP712_DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 internal constant CLAIM_TYPEHASH = keccak256("Claim(uint256 envelopeId,address recipient)");

    Kismet internal kismet;
    MockERC20 internal usdc;
    MockERC20 internal eurc;

    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal stranger = makeAddr("stranger");
    address internal signer;
    uint256 internal signerKey;

    function setUp() public virtual {
        vm.warp(T0);
        (signer, signerKey) = makeAddrAndKey("claimSigner");
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        eurc = new MockERC20("Mock EURC", "mEURC", 6);
        address[] memory tokens = new address[](2);
        tokens[0] = address(usdc);
        tokens[1] = address(eurc);
        kismet = new Kismet(tokens);
        usdc.mint(creator, 1e15);
        eurc.mint(creator, 1e15);
        vm.startPrank(creator);
        usdc.approve(address(kismet), type(uint256).max);
        eurc.approve(address(kismet), type(uint256).max);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- params / creation

    function _params(uint128 total, uint16 slots, Kismet.Split split) internal view returns (Kismet.CreateParams memory p) {
        p.token = address(usdc);
        p.kind = Kismet.Kind.Shared;
        p.split = split;
        p.totalAmount = total;
        p.slots = slots;
        p.expiry = uint64(block.timestamp + 7 days);
        p.window = 0;
        p.claimSigner = signer;
        p.seedHash = split == Kismet.Split.Lucky ? keccak256(abi.encodePacked(SEED)) : bytes32(0);
        p.lockedTo = address(0);
        p.blessing = "good luck";
    }

    function _lockedParams(uint128 total, address to) internal view returns (Kismet.CreateParams memory p) {
        p = _params(total, 1, Kismet.Split.Equal);
        p.kind = Kismet.Kind.Locked;
        p.claimSigner = address(0);
        p.lockedTo = to;
    }

    function _create(Kismet.CreateParams memory p) internal returns (uint256 id) {
        vm.prank(creator);
        id = kismet.createEnvelope(p);
    }

    function _createShared(uint128 total, uint16 slots, Kismet.Split split) internal returns (uint256) {
        return _create(_params(total, slots, split));
    }

    function _createTimed(uint128 total, uint16 slots, uint32 window, uint64 expiry) internal returns (uint256) {
        Kismet.CreateParams memory p = _params(total, slots, Kismet.Split.Equal);
        p.window = window;
        p.expiry = expiry;
        return _create(p);
    }

    function _createLocked(uint128 total, address to) internal returns (uint256) {
        return _create(_lockedParams(total, to));
    }

    // ---------------------------------------------------------------- signatures

    function _domainSeparator() internal view returns (bytes32) {
        return keccak256(
            abi.encode(EIP712_DOMAIN_TYPEHASH, keccak256("Kismet"), keccak256("2"), block.chainid, address(kismet))
        );
    }

    function _digest(uint256 id, address recipient) internal view returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(CLAIM_TYPEHASH, id, recipient));
        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
    }

    function _sign(uint256 pk, uint256 id, address recipient) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, _digest(id, recipient));
        return abi.encodePacked(r, s, v);
    }

    function _claim(uint256 id, address recipient) internal {
        bytes memory sig = _sign(signerKey, id, recipient);
        vm.prank(stranger);
        kismet.claim(id, recipient, SEED, sig);
    }

    function _tryClaimReverts(uint256 id, address recipient, bytes4 selector) internal {
        bytes memory sig = _sign(signerKey, id, recipient);
        vm.expectRevert(selector);
        vm.prank(stranger);
        kismet.claim(id, recipient, SEED, sig);
    }

    // ---------------------------------------------------------------- views

    function _env(uint256 id) internal view returns (Kismet.Envelope memory) {
        return kismet.getEnvelope(id);
    }

    // ---------------------------------------------------------------- per-code helpers

    /// @dev n deterministic keys, sorted by derived address ascending; amounts >= MIN.
    function _buildCodes(uint256 n) internal returns (CodeSet memory c) {
        c.keys = new uint256[](n);
        c.signers = new address[](n);
        c.amounts = new uint128[](n);
        for (uint256 i = 0; i < n; ++i) {
            uint256 pk = 1000 + i;
            address a = vm.addr(pk);
            uint256 j = i;
            while (j > 0 && c.signers[j - 1] > a) {
                c.signers[j] = c.signers[j - 1];
                c.keys[j] = c.keys[j - 1];
                --j;
            }
            c.signers[j] = a;
            c.keys[j] = pk;
        }
        for (uint256 i = 0; i < n; ++i) {
            c.amounts[i] = MIN + uint128((i * 37) % 11) * 1_000;
            c.total += c.amounts[i];
        }
        bytes32[] memory nodes = MerkleBuilder.leaves(c.signers, c.amounts);
        c.root = MerkleBuilder.root(nodes);
        c.proofs = MerkleBuilder.proofs(nodes);
    }

    function _publish(CodeSet memory c, uint32 window, uint64 expiry) internal returns (uint256 id) {
        vm.prank(creator);
        id = kismet.createPerCodeEnvelope(address(usdc), expiry, window, "gift list", c.signers, c.amounts);
        c.id = id;
    }

    function _createCodes(uint256 n) internal returns (CodeSet memory c) {
        c = _buildCodes(n);
        _publish(c, 0, uint64(block.timestamp + 7 days));
    }

    function _claimCode(CodeSet memory c, uint256 idx, address recipient) internal {
        bytes memory sig = _sign(c.keys[idx], c.id, recipient);
        vm.prank(stranger);
        kismet.claimCode(c.id, recipient, c.signers[idx], c.amounts[idx], c.proofs[idx], sig);
    }
}
